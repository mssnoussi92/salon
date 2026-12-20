# ADR-0020-SOURCES: Several accounts together, design (other sources and grouped Live TV)

| | |
|---|---|
| Release / milestone | v0.1, round 12 (the Fold 4 part 1, OD-14 item 4); the implementation is round 13. No row in 07 yet: the orchestrator's task of 2026-12-19 |
| Priority, size | M; M (design) |
| Lane, author | TL (ADR in `docs/adr/`); the shapes and specifications in L3's folders (`core/domain/matching`, `core/app/sources`) and L7's (`core/app/playback/other-sources.ts`), written by the TL for this design PR only |
| Reviewer | A different agent; the owner reads the household side (open questions in ADR-0020); BE-2, PLT and FE review the shapes their lanes will build |
| Design PR first? | This is the design PR (07 DL-14): interfaces and specification tests, no implementation, no contract file |
| Brief written by, date | TL for the orchestrator, 2026-12-19, from OD-14, OD-11, OD-10, the ideas list and the code on `main` |
| Status | In review (PR #16) |

## 1. Goal
Decide how Salon uses the household's other saved accounts while one is in use: find the same channel, film or episode elsewhere when a stream fails (automatically, on request, or not at all), offer a source change from the player at any time, and group Live TV across accounts. Write it as ADR-0020 (Proposed), with the new modules' shapes and their specifications, so round 13 builds it without a redesign.

## 2. Acceptance criteria (copied, not linked)
- **OD-14 item 4:** "Other sources: when a channel or a film fails, Salon looks for the same title in the household's other saved accounts. A setting chooses automatic (it switches by itself and says which account it now uses) or manual (it lists the sources and the person chooses). The player's menu also offers a manual source change at any time." "Grouped Live TV: categories with the same name across accounts become one, with one row per channel and its sources." "One dashboard for every account …: with the companion." Rules: "OD-10's 'try first'; one stream per screen, with the lease released before another account's stream opens; each account counts its own connections; never a full catalogue on a device: one category at a time per account; matching by normalised name, and the source in use is always shown."
- **OD-11 item 3 (seams):** "library records and preferences stay keyed by the account's `sourceKey`; nothing assumes only one account exists; the link map and the item facts work across accounts."
- **Task (1)–(6):** how another account's catalogue is read without `SessionService.activate` (credentials from the `SecretStore` only, never in routes or logs; one category at a time per account); matching (category by normalised name and content-language tags, then the item; never guessed; ties and partial matches; what is cached); other sources in the player (the setting and its default, the automatic order, the words, the manual list, the lease across accounts); grouped Live TV (rail, rows, favourites and progress per account, category options and hidden categories); what waits for the companion; the exact contract changes, the modules and lanes, round 13's items with sizes, order and roles; the docs/03 and docs/05 sections to update; specification tests for matching and automatic switching.
- **Checks:** no frozen contract file changed; `pnpm verify` green; `pnpm knip` no worse than `main`; CI green.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `DataClient`, `CatalogueRepository`, `LibraryRepository`, `LoadOpts` (Data API); `CatalogueService`; `PlaybackController`, `PlayContext`, `ZapEntry`, `StreamLease` (ports/playback.ts); `SecretStore`; the domain types, ids and error codes.
- **Contract change needed** (not made here; round 13's `CORE-01b`): `PlayOrigin` (the origin's account, key, summary, series and tags) and `PlayContext.origin?`, `ZapEntry.accountId?` in `core/ports/playback.ts`, exact TypeScript in ADR-0020 §6.
- **New, L3's own:** `core/domain/matching/types.ts` (`MatchLevel`, `MatchRules`, `CategoryKeyOf`, `ItemFactsOf`, `CompareItems`, …), `rules.ts` (`MATCH_RULES` v1, data); `core/app/sources/types.ts` (`SourceSessionPool`, `SessionHold`, `PlayHolds`, `SourceFinder`, `FindRun`, `AccountSearch`, `SourceCandidate`, `GroupedLive`, …), `limits.ts` (`POOL_LIMITS`, `FINDER_LIMITS`, `live.allAccounts`).
- **New, L7's own:** `core/app/playback/other-sources.ts` (`OtherSources`, `OtherSourcesState` with the run's `FailedPlay`, `RefuseStart` for the controller's hook, `playback.otherSources` with default `ask`, `FALLBACK_TRIGGERS`, `ACCOUNT_WIDE_FAILURES`, `OTHER_SOURCES_LIMITS`).
- Nothing is exported from the package indexes yet: the implementation items do it.

## 4. Doc sections that apply
- decisions-log OD-14, OD-11, OD-10, OD-09 item 6, OD-08; the ideas list "Several accounts together".
- ADR-0004 §5, §7; ADR-0005 §1; ADR-0007; ADR-0008 §4; ADR-0011; ADR-0019 §1, §2, §7.
- 03 §3.3, §3.4.3–§3.4.5, §4.5, §4.9, §5.1–§5.3, §6.3; `core/app/playback/DESIGN.md` §6.5, §8.
- 05 §4.6, §4.11, §4.12, §4.14, §4.17, §5.4, §5.8 (to update in round 13, listed in ADR-0020 §8).

## 5. Files and lane
- **Wrote:** `docs/adr/0020-several-accounts-together.md`, `docs/adr/README.md` (the row, the next number), this brief; `packages/core/src/domain/matching/{types,rules,matching.test}.ts`; `packages/core/src/app/sources/{types,limits,sources.test}.ts`; `packages/core/src/app/playback/{other-sources,other-sources.test}.ts`.
- **Not touched:** `core/ports`, `core/domain` outside `matching/`, `core/data/api.ts`, `core/app/catalogue.ts` (frozen); docs/03, docs/05, docs/02 (listed for round 13); docs/07 (orchestrator); `apps/web`.

## 6. Dependencies
CORE-07c (sessions per account in the runtime), CORE-11a (SessionService), CORE-18a/b (normaliser, classifier, visibility), PLY-01a/b (controller, classifier, busy retry), US-24, US-46: all merged. OD-14 item 3's failure panel (round 12) is where the offers go.

## 7. Test plan
- **Now (Node, `core`):** the data and limits (`MATCH_RULES` folded and without language words; the setting's default `ask`; the trigger tables are known codes and leave out `DEVICE_OFFLINE`; the limits); the case tables' inputs against CORE-18a's classifier today; the shapes hold no URL, secret, host or nickname (type level).
- **Round 13:** each `it.todo` (category keys, item facts and levels, episodes and ties; pool P1–P11, play holds H1–H9; finder F1–F15; grouped G1–G15; switching A1–A15, Ask me and Do nothing B1–B7, the list C1–C5, one stream and the library D1–D4, the controller with an origin E1–E8) becomes a test; the controller's spec harness keeps `maxOpen ≤ 1`; the several-accounts mock (`QA-02b`).
- **Device checks** (owner, Fold 4, after round 13): two saved accounts, a channel that fails on one; Ask me offers the other; Switch automatically plays it with "Now playing from"; grouped Live TV shows one Sports entry.

## 8. Budgets
None in this PR (no bundle change: nothing here is imported by the app). Round 13: the player and Live TV screens are lazy chunks; CSS within CHORE-BUDGET-1's split.

## 9. Privacy and safety notes
Credentials from the `SecretStore` only, in the worker's memory while a session is held; never in a route, log, library record or report (non-negotiable 12). One stream per screen through the lease (4). One category at a time per account, at most 2 per lookup, never `listAllItems` (5). Placeholders only in the specifications (2).

## 10. Out of scope
Any implementation; the contract change itself; the dashboard, merged film and series rails, search across accounts (the companion's step); fuzzy matching; a stored link map.

## 11. Open points
- Owner: ADR-0020's four open questions (accounts that take part, the default "Ask me", Home rows from every account, grouped Live TV on by default).
- UNVERIFIED: matching cost on the TVs (main thread); how real panels answer a second account's stream while another screen uses it; that two providers' copies of a film share a timeline; whether an html5 start failure read as `ACCOUNT_BUSY` (no status) should mark a copy's account busy (ADR-0020 §3.8); whether a provider that is down should mark its account out, which `PROVIDER_DOWN` doesn't, because one stream's 5xx gives it too (ADR-0020 §3.3 item 8).
- Plan note for the DL: round 13's items and order are in ADR-0020 §8; PRD rows (`ACC-05` into v0.1, US-65 to US-68) are the PO's.
