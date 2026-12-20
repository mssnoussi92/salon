# ADR-0020: Several accounts together: other sources and grouped Live TV

- **Status:** Proposed (2026-12-19), design PR `ADR-0020-SOURCES` (#16). It becomes Accepted when that PR merges: the owner decides the household's side (the setting's default, what is grouped), the TL the technical side. Round 13 builds it (§8).
- **Related:** decisions log OD-14 item 4, OD-11 items 2 and 3, OD-10 (try first), OD-09 item 6, OD-08; PRD `ACC-05` (brought into v0.1 by OD-14), US-19, US-20, US-22, US-24, US-25, US-40, US-46, US-63; ADR-0004 §5, §7 (one category at a time, the byte guard); ADR-0005 §1 (the lease); ADR-0007 (scopes); ADR-0008 §4 (credentials in the worker); ADR-0011 (one resident index); ADR-0019 (classifier, normaliser, visibility); 03 §3.3, §3.4.3–§3.4.5, §4.5, §4.9, §5.1, §6.3; [ideas list](../ideas-beyond-the-provider.md) "Several accounts together"

## Context
- **OD-14 item 4** brings "several accounts together" forward, design first, in three steps: (1) **other sources**: when a channel or a film fails, Salon looks for the same title in the household's other saved accounts, automatically or by the person's choice, and the player's menu offers a source change at any time; (2) **grouped Live TV**: categories with the same name across accounts become one, with one row per channel and its sources; (3) **one dashboard** for every account, with the companion. Its rules: OD-10's "try first"; one stream per screen, released before another account's stream opens, each account counting its own connections; never a full catalogue, one category at a time per account; matching by normalised name, and the source in use always shown.
- **What exists:**
  - The data runtime (`CORE-07c`) already keeps one session per `AccountId` in a map, and `DataClient.catalogue(accountId)` and `resolvePlayback(accountId, …)` serve any open session. What keeps it to one is `SessionService`: `activate` closes the old session before it opens the new one (03 §4.9). `AccountService.clearCache` opens and closes a short session of an account that isn't active.
  - The catalogue cache is keyed by `AccountId`, its 50 MB budget by `sourceKey` (03 §5.1, §5.3). The byte guard is per request: each provider gets the profile's `maxCategoryBytes` (ADR-0004 §7, OD-13).
  - `PlayContext.accountId` names the account a stream is resolved from, the failure classifier checks that account, and the lease is one per app whatever the account (ADR-0005 §1).
  - **A `SourceKey` names a host, not an account.** Two subscriptions on one panel share a `sourceKey` and a `libraryKey` but have their own credentials, packages of channels and connection counts. So sessions, lookups and connection facts are keyed by `AccountId` here; library records stay keyed by `libraryKey` (the account's `sourceKey` at creation, OD-11 item 3).
  - Names differ across providers: prefixes (`FR:`, `|FR|`), quality tags (`HD`, `FHD`, `4K`), years in brackets, version tags (`MULTI`, `VOSTFR`); category names too (`FR | Sports`, `fr - SPORTS`, `French Sports`, and on live `France Sports`). CORE-18a's normaliser and classifier already fold the spellings and read the language parts.
  - US-24 (live auto-reconnect) and US-46 (film recovery) retry the same source three times before a failure shows. OD-14 item 3 (round 12) shows a failure as a panel above the player's bottom bar, with the controls still usable: the other-source offers go into that panel.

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
   - "Read-only" is a rule on who uses it: only the finder, grouped Live TV and the other-sources policy read another account (categories, items, details, now/next, and the stream of a copy). `CatalogueService` (frozen) still follows only the account in use, so no existing screen shows another account's data by accident.
3. **Credentials** come only from the `SecretStore`, read at the open and not kept by the pool. They stay in the worker's memory while a hold or the idle delay lasts; the worker's redactor already gets every secret it holds. Never in a route, a log, the library or a report. An account whose secrets are gone (`STORAGE_LOST`) is left out of lookups, logged once per page with its code only.
4. **Limits.** At most 4 lookup sessions besides the active one: past that, the least recently used session with only `lookup` holds closes. A session with a `play` hold never closes. Every session of an account closes at once when the account is removed or replaced; a replaced account opens again with its new secrets at its next hold. Remove all accounts and Reset close them all. Logs carry the purpose and a code, never a nickname, a host or an `AccountId`.
5. **Which accounts take part:** every saved account, in the Accounts manager's order (US-06), except one whose last status is expired, banned or disabled, or whose countdown has run out. An account whose status is `unknown` takes part (OD-10: try first). A per-account "use as another source" switch is not offered in this step (open question 1).

### 2. Matching across accounts
Pure functions in `core/domain/matching/` (L3), built on CORE-18a: `foldWords` (ADR-0019 §7 steps 1–7) and the content-language rules. Their own words and limits are data (`MATCH_RULES`, with a `dataVersion`), tuned in data PRs with fixture tests. **Exact keys only:** a match is never guessed, partial names never merge, and every candidate says how sure it is.

1. **Category key** (grouped Live TV, and the finder's first step):
   1. same kind only; an adult category matches only an adult one;
   2. equal language tags (`Category.langTags`); an untagged category matches only an untagged one;
   3. the **topic words**: the folded words of the name that no classifier rule consumed (prefix, markers, language words, country names), each once, sorted. The classifier returns them (`CategoryClassification.unclaimed`, L3's own type, round 13);
   4. when the topic words hold both Latin-script and Arabic-script words, only the Latin ones count: a bilingual name is a translation (`Sports | رياضة` and `Sports` share a key);
   5. no topic word and no tag: no key, never grouped.

   So `FR | Sports`, `fr - SPORTS`, `French Sports` and, on live only, `France Sports` share one key; `Sports`, `Sports HD`, `DE | Sports` and `Sports [مترجم]` each stay apart.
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

   Automatic switching takes `exact` only. The manual list shows all three, labelled. Ties (`Channel A HD` and `Channel A FHD` in one account) keep the provider's order; none is dropped.
4. **The bounded lookup** (`SourceFinder`, `core/app/sources`, L3). To find an origin item in another account it reads, one at a time:
   1. that account's category list of the item's kind (cached 6 h);
   2. its categories whose key equals the key of one of the origin item's categories, **at most 2** (`maxCategoriesPerAccount`), one at a time, through the byte guard;
   3. for an episode, the matched series' detail (cached 24 h), then the episode by season and number, never by its title.

   No matching category means "not found in ‹nickname›": the finder never scans other categories and never calls `listAllItems` (non-negotiable 5). A category over the device's limit gives "too big for this device" for that account. Lookups run in the `user` lane while the person waits (a failure, the list), and a zap, Back or a newer play aborts them. Automatic mode looks at accounts one after another and stops at the first exact candidate; the list looks at up to 2 accounts at a time.
5. **What is cached:**
   - the lists in each account's `salon-cache` entries, as any category, TTLs unchanged;
   - find results (found, not found, too big) in memory only: at most 200, until that account's contents TTL (12 h) or a `changed` revalidation of its categories; dropped for an account removed or replaced;
   - category keys, computed when a list is read, memoised per account, kind and `fetchedAt`.

   Nothing new in IndexedDB and no cross-account link map stored: the link map with TMDB ids is later work (ideas list); the seam stays (OD-11 item 3).
6. **Where it runs:** on the main thread, over the compact items the RPC returns anyway. UNVERIFIED on the TVs: folding a 5,000-item film category (tens of milliseconds expected on the Fold 4). If a TV needs it, a worker-side lookup that returns only the matches is a later Data API change of its own.

### 3. Other sources in the player
1. **The setting `playback.otherSources`** (a device `Setting`, 03 §5.2; Settings → Playback, shown with two or more saved accounts): "When a stream fails": **Switch automatically** (`auto`) · **Ask me** (`ask`, the default) · **Do nothing** (`off`).
   - **Why "Ask me" by default:** switching by itself opens a stream on an account another screen of the household may be using. v0.1 can't see the other screens (heartbeats are v0.2, OD-10 item 3), and a panel may cut the older stream instead of refusing the new one (OD-10; UNVERIFIED on real panels). Matching by name can't be perfect either, so the household should first see what was matched. "Ask me" is one tap away from automatic. The default is revisited with the companion's heartbeats (§5).
2. **What starts it:** the `failed` state with a code in `FALLBACK_TRIGGERS` (data): `STREAM_FAILED`, `TITLE_REMOVED`, `ACCOUNT_BUSY`, `ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED`, `AUTH_REFUSED`, `PROVIDER_DOWN`, `PROVIDER_UNREACHABLE`, `FORMAT_UNSUPPORTED` (another provider's copy may have another container). Never `DEVICE_OFFLINE` (no account helps), `UNKNOWN` or a storage code. It runs after the same-source recovery (US-24's three tries, US-46's), which comes first because the person chose that account. Never for another app (VLC, Copy link).
3. **Switch automatically (`auto`):**
   1. **order:** the accounts of §1.5 in saved order, without the failed one, without one that is out (item 8), and without one that answered `ACCOUNT_BUSY` in the last 5 min (in use elsewhere). The list still offers both;
   2. per account, `exact` candidates in provider order; at most 2 tries per account and 3 in all per failure;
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
4. **Ask me (`ask`):** the same lookup runs as the failure shows ("Looking in your other accounts…"). The panel offers up to 3 sources as **Play from ‹nickname›** buttons (`exact` first, then `likely` and `differs` with "Year unknown" or "Other language version"), then **Other sources…**. Nothing plays by itself. Nothing found: "Not in your other accounts", no button. A chosen offer that fails brings the other offers back, without it. The failure shown stays the one the run started from (item 3.6).
5. **Do nothing (`off`):** no lookup on a failure, so no request to another account; the panel is OD-14 item 3's.
6. **The source is always shown:** with two or more saved accounts, the player's top line names the account playing ("‹title› · ‹nickname›"); with one, nothing changes. The nickname is `AccountView.nickname`, masked as every screen shows it (US-10).
7. **The manual list, at any time:** the player's ⋯ menu gains **Other sources** (films, episodes and live, with two or more saved accounts). A sheet lists the source playing ("In use"), then every other account in saved order with its state: its candidates with their level and the copy's own name (so `HD` or `VOSTFR` shows), "Looking…", "Not found", "Too big for this device", "Didn't answer", "Expired", or "In use elsewhere" (a recent `ACCOUNT_BUSY`; still selectable: try first).
   - Choosing a candidate plays it like an automatic try, and ends its account's out mark (the person asked for it).
   - Choosing the origin's own account is Try again: the origin plays again, without an origin.
   - On a grouped Live TV row, the sheet lists the row's sources (§4.9), with no find. An account with no source in the row says what the entry's notes say ("Didn't answer", "Too big for this device"), else "Not found".
8. **The lease across accounts:** one stream per screen, as now. A copy starts through the same `StreamLease`, so the failed or playing stream is released and detached before the copy's first request (ADR-0005 §1, G1). Nothing opens a second stream to test a copy (no probe, no preview). `PlayHolds` keeps the copy's session open while it plays (§1.1). ADR-0005 needs no amendment: no feature here uses a second stream.
   - Each account counts its own connections: a copy's `ACCOUNT_BUSY` concerns that account only. The classifier checks `ctx.accountId`, the copy's, through `SessionService.refreshStatus(id, 'play-refused')`, which uses `checkDraft` for an account that isn't active.
   - UNVERIFIED: html5 sees no HTTP status, so the classifier's last step reads any start failure of an Active account as `ACCOUNT_BUSY` (`core/app/playback/DESIGN.md` §6.5). A copy's plain network or format failure may then put its account in `busy` for 5 min. The cost is small: a busy account only leaves the automatic tries, and the list still offers it. The owner's device test says whether the mark should wait for a refusal the app can read (a status, which hls.js sees).
9. **The library follows the chosen item** (`origin`, §6). So Resume and Continue watching on the account in use keep working.
   - A copy's resume points are saved under `origin.itemKey`, with the origin's snapshot: `origin.item`, `origin.seriesId` and `origin.langHint`, never the copy's series or tags.
   - The player's favourite button toggles the origin.
   - The next episode comes from `origin.seriesId` in the origin's account, with its own fallback if it fails. An episode's origin is always the account in use's, because series pages read `CatalogueService`.
   - **Previous channel and a copy.** The history keeps each live context that reached `starting`, whole: after a switch, the copy's, with its origin. It counts a copy as its origin's channel: it compares `(origin?.accountId ?? accountId, origin?.itemKey ?? itemKey)`, the account too, because two subscriptions on one host share a `libraryKey`, so their `ItemKey`s can be equal. So:
     - a copy that starts takes its failed origin's place: previous channel goes to the channel before the failed one, not back to it;
     - previous channel back to a channel a copy played replays that copy's context whole: from the copy's account, with its origin. The frozen `zapList` doc already says previous channel keeps the previous context whole. The copy is what last played; the origin failed moments before and would likely fail again. If the copy fails now, its run starts as for any failure (A15);
     - a zap (CH±) builds its context from the zap list, with no origin (§6, E4), so CH+ then CH− comes back to the origin's own account;
     - the settle check uses the same comparison: a burst of presses that comes back to the channel a copy plays requests nothing.
   - UNVERIFIED: that two providers' copies of a film share a timeline (±2 s).
10. **The account in use doesn't change:** the header chip still names it, and playing a copy never calls `SessionService.activate`. "Switch account" stays its own action (`ACC-05`'s v0.1 action in the error panel).
11. **The words**, proposed here and settled in docs/05 (`DOC-0020`); ‹name› is the account's name as the Accounts manager shows it:

    | Where | English | Français |
    |---|---|---|
    | Settings → Playback | When a stream fails: Switch automatically · Ask me · Do nothing | Quand une lecture échoue : Changer automatiquement · Me demander · Ne rien faire |
    | The failure panel | Looking in your other accounts… · Trying ‹name›… · Play from ‹name› · Other sources… · Not in your other accounts · Also tried: ‹name›, ‹name› | Recherche dans vos autres comptes… · Essai avec « ‹name› »… · Lire depuis « ‹name› » · Autres sources… · Introuvable dans vos autres comptes · Essayé aussi : « ‹name› », « ‹name› » |
    | After a switch | Now playing from ‹name› | Lecture depuis « ‹name› » |
    | The player's ⋯ menu and its sheet | Other sources · In use · Year unknown · Other language version · Not found · Too big for this device · Didn't answer · Expired · In use elsewhere | Autres sources · Utilisé · Année inconnue · Autre version linguistique · Introuvable · Trop volumineuse pour cet appareil · Pas de réponse · Expiré · Utilisé ailleurs |
    | Settings → Accounts; a Live TV row | Live TV from every account · 2 sources | TV en direct de tous les comptes · 2 sources |

### 4. Grouped Live TV
1. **When:** the setting `live.allAccounts` ("Live TV from every account", Settings → Accounts, shown with two or more saved accounts) is on, which is the default, and at least two accounts take part (§1.5). Otherwise Live TV is exactly as today. On by default because OD-14 asks for it and its cost is bounded: one cached category list per account, one category per account for each entry opened.
2. **The rail:** one entry per category key (§2.1) across the accounts. An entry holds every member category of every account, several of one account when their names fold the same. Favourites first. Then the entries with a member of the account in use, in its order; then the others, account by account in saved order, each in its own order.
3. **Visibility per member, under its own library** (ADR-0019 §2): the adult flag and that host's adult switch, its override, its tags against that host's selection. An entry shows when one member is visible; a hidden member gives no channels.
4. **Hiding and showing:** "Hide this category" (⋯ Category options) writes a `hide` override for every visible member, each in its own library (`libraryKey`, `categoryId`, `nameSnapshot` as now). Showing stays in Settings → Content languages (05 §4.12: no Hidden categories row), which gains an **account chooser** with two or more taking part, starting on the account in use, so another host's categories can be ticked again. An entry hidden in two libraries is shown again in each.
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
- **One dashboard:** one Home, and Movies and Series rails over every account with one card per title. Merging film and series categories on a device means N large downloads per screen held in the main thread; the companion's per-account indexes serve pages instead.
- **Search across accounts:** ADR-0011 keeps one resident index per companion; several indexes are that step's ADR change.
- **Favourites, Continue watching and Up next from every account on Home.** They are library data, so they could come earlier without the companion (open question 3).
- **The link map** with TMDB ids and "Not this film?" (ideas list), which lifts film matches above names.
- **Heartbeats:** which screen plays on which account, so automatic switching skips an account in use and its default can become `auto`.
- **Paged categories** (OD-13 item 4) for a member too big for the device.

### 6. Contract changes needed (round 13's first item, `CORE-01b`, a contract PR)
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

Nothing else changes: not the Data API, `CatalogueService`, the domain types, the ids or the error codes. Lookups are ordinary sessions (§1.2); the new services, settings and limits are L3's and L7's own (§7); match keys are computed, never stored. The consumers to update with it: `core/app/playback` (`zap.ts`, the zapper's history, `next-episode.ts`, the resume saver, the busy retry), `features/player`, `features/live`.

### 7. Modules and lanes
| Module | Lane | What it holds |
|---|---|---|
| `core/domain/matching/` | L3 BE-2 | `MATCH_RULES` (data), category keys, item facts, levels; the classifier's `unclaimed` words in `core/domain/language/` |
| `core/app/sources/` | L3 BE-2 | `SourceSessionPool`, `PlayHolds` (the `play` holds, around the controller's resolver), `SourceFinder`, `GroupedLive` (and the `live.allAccounts` setting, now/next of any account); `SessionService`, `AccountService` and `ContentLanguageService` (another host's choices for the account chooser) moved onto the pool |
| `core/app/playback/other-sources.ts` and the controller | L7 PLT | The `playback.otherSources` setting, the trigger tables, automatic, Ask me and the manual list, the out marks and `refuse`. In the controller (L7's own types, not contracts): `origin` and `ZapEntry.accountId`; the `refuse` hook before a start (§3.3 item 8); the banner's account passed to `NowNextLookup` (§4.8); the previous-channel history by the chosen item (§3.9) |
| `ui/features/player`, `live`, `settings`, `languages` | L6 FE-2, FE-3 | The panel's offers, the Other sources sheet, the source line; grouped rail and rows; the two setting rows; the account chooser |
| `apps/web/src/app.ts` | L5 FE-1 (a few lines, by the item that needs them) | The pool, `PlayHolds` around the controller's resolver, the finder, grouped Live TV and the policy (bound to the controller's `refuse`) wired once |
| `packages/test-fixtures` (mock provider) | L2 BE-1 | Two or three mock accounts on their own ports with overlapping catalogues (placeholder names), busy and expired modes |

This design PR adds the shapes and their specifications only: `core/domain/matching/{types,rules,matching.test}.ts`, `core/app/sources/{types,limits,sources.test}.ts`, `core/app/playback/{other-sources,other-sources.test}.ts`. No implementation and no contract file.

### 8. Round 13: the work items
Sizes as 07 §4.0 (S ≈ 0.5, M ≈ 1.5, L ≈ 3.5 agent-days). An L is split into PRs of about 400 lines.

| Order | ID | Item | Lane, role | Size | Needs |
|---|---|---|---|---|---|
| 1 | `CORE-01b` | Contract PR: `PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId` (§6); 03 §3.4.5 | Contracts, TL (+PLT, FE review) | S | This ADR accepted |
| 1 | `DOC-0020` | docs/05 sections for the offers, the sheet, the source line, grouped Live TV, the settings and the chooser, EN and FR words; docs/03 sections (below); this ADR's status, here and in the ADR README | TL with FE-1 | M | This ADR |
| 1 | `CORE-19a` | `SourceSessionPool` and `PlayHolds`; `SessionService` and `AccountService` through it | L3 BE-2 | M | none |
| 1 | `QA-02b` | Mock provider: several accounts, overlapping placeholder catalogues, busy and expired per account | L2 BE-1 | M | none |
| 2 | `CORE-19b` | Matching: `MATCH_RULES`, keys, facts, levels; the classifier's `unclaimed` | L3 BE-2 | M | none (BE-2 after 19a) |
| 3 | `CORE-19c` | `SourceFinder` (bounded lookup, memory cache) | L3 BE-2 | M | 19a, 19b |
| 3 | `PLY-28` | Other sources: the setting, automatic, Ask me, the manual list's model, the out marks; in the controller `origin`, `ZapEntry.accountId`, `refuse`, now/next by account, the history by the chosen item | L7 PLT | L | `CORE-01b`; 19a (`PlayHolds`); 19c (a fake finder until then) |
| 4 | `US-65` | Player: the panel's offers, Other sources sheet, "Now playing from", the source line | L6 FE-2 | M | `PLY-28`, `DOC-0020`, OD-14 item 3's panel (round 12) |
| 4 | `US-66` | Settings: "When a stream fails", "Live TV from every account" | L6 FE-3 | S | `PLY-28`, 19d's setting |
| 4 | `CORE-19d` | `GroupedLive`: groups, rows, per-library visibility, favourites across libraries; another host's content-language choices | L3 BE-2 | L | 19a, 19b |
| 5 | `US-67` | Grouped Live TV screen: rail, rows with sources, zapping across accounts, hide | L6 FE-3 | L | 19d, `CORE-01b`, `DOC-0020` |
| 5 | `US-68` | Content languages: the account chooser | L6 FE-3 (or FE-2) | S | 19d |

About 17 agent-days. Steps 1 and 2 of OD-14 can ship separately: other sources (`CORE-19a`–`c`, `PLY-28`, `US-65`, `US-66`'s first row) does not wait for grouped Live TV. The PRD rows (`ACC-05` into v0.1, new stories US-65 to US-68) are the PO's; the plan rows in 07 are the orchestrator's.

**Docs to update in round 13** (kept as they are in this PR):
- **03:** §2.3 (the new components), §3.3 (the worker holds the active session and lookups), §3.4.4 (the pool and `PlayHolds`, the finder, grouped Live TV; the session services on the pool; `CatalogueService` still the active account's), §3.4.5 (`origin`, `ZapEntry.accountId`, the policy, no busy retry with an origin), §4.5 (the fallback after recovery), §4.9 (the switch through the pool), a new §4.11 "Several accounts together", §5.1 (keyed by `AccountId`, library by origin), §5.2 (the two `Setting` keys), §6.3 (the classifier for a copy), §6.4 (degradation rows), §7.2 (credentials of several accounts in the worker's memory).
- **05:** §4.6 (grouped rail and rows, "2 sources", the foot lines), §4.11.1, §4.11.3, §4.11.4 (⋯ Other sources, the source line), §4.11.6 (Looking, Trying), §4.12 (the two rows), §4.14.2 (the words), §4.16 (the Other sources sheet), §4.17 (the account chooser), §5.4 (focus maps of the panel's offers and the sheet), §5.8 (touch).
- **02:** `ACC-05` (Later → v0.1, OD-14) and the new stories.

## Consequences
- **Positive:**
  - When one account fails, the household gets the same channel or film from another with one tap, or none, and always sees which account plays.
  - No contract change beyond two optional fields; the worker, the cache and the byte guard work as they are.
  - The library stays where it was: favourites and progress keep their keys, Resume and Continue watching keep working after a switch.
  - Every match says how sure it is, and automatic switching never acts on a guess.
- **Negative:**
  - Exact names miss some copies (`Sports` against `Sport`, a film in categories of other names). The finder says "not found" rather than scanning: non-negotiable 5 wins. The rules can be tuned as data; the companion's indexes and the link map do better (§5).
  - More credentials in the worker's memory at once (up to 5 accounts), and more calls to other providers when Live TV is grouped.
  - Grouped Live TV merges lists on the main thread; UNVERIFIED on the TVs, which come last (OD-14).
  - A category hidden on two hosts is shown again in each host's review list.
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

## Open questions for the owner
Answered in the design PR's review; until then the team proceeds as written.
1. **Every saved account takes part** in other sources and grouped Live TV (§1.5). Is there an account you would rather keep out (a trial you test with, say)? If so, a "use as another source" switch per account goes into round 13.
2. **"Ask me" is the default** when a stream fails (§3.1). Would you rather have "Switch automatically" from the start, knowing it may take a connection another screen uses? The setting also has a third choice OD-14 doesn't name, **"Do nothing"** (no request to another account at all): keep it?
3. **Favourites and Continue watching from every account on Home** need no companion (§5). Bring them into round 13, or keep them for the companion's step?
4. **Grouped Live TV is on by default** with two or more accounts (§4.1). Keep it on?

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-19 | New ADR, Proposed, with the design PR `ADR-0020-SOURCES`. Revised in its review (PLT, round 1): `PlayOrigin` carries the origin's series and tags; `PlayHolds` owns the `play` holds; the policy's state carries the run's failure; the controller's `refuse` hook for an out account; now/next and the history across accounts. | OD-14 item 4, OD-11 item 2 |
| 2026-12-20 | Revised in its review (PLT, round 2): `PROVIDER_DOWN` stays a trigger but marks no account out (a stream's own 5xx gives it without the account check); previous channel keeps the previous context whole, a copy's with its origin, and the history compares the chosen item's account and key; a live copy's banner reads now/next from its account; "the active one" during a switch. | OD-14 item 4, OD-10 |
