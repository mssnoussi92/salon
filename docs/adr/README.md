# Architecture Decision Records

## Precedence rule (read this first)
When two documents disagree, the higher rule wins. Every agent applies it; nobody implements the lower version.

1. **Owner decisions** win over everything: [`00-context.md`](../00-context.md) §6 and [`decisions-log.md`](../decisions-log.md) (OD-01, OD-02, …).
2. **What** the product does: [`02-prd.md`](../02-prd.md), as amended by the owner's decisions and by the accepted PRD refinements A1–A5 ([`03-architecture.md`](../03-architecture.md) §0.2).
3. **How** it is built: the **newest accepted ADR** on the topic, then by topic:
   - [`03-architecture.md`](../03-architecture.md) for contracts and modules
   - [`04-tech-stack.md`](../04-tech-stack.md) for tools (exact versions in [`toolchain-lock.md`](../toolchain-lock.md))
   - [`06-infrastructure.md`](../06-infrastructure.md) for the server and operations
   - [`05-ux-design.md`](../05-ux-design.md) for look and interaction
4. [`07-delivery-plan.md`](../07-delivery-plan.md) **only sequences work**. It never overrides a technical decision.

The same rule is in [`docs/README.md`](../README.md) and in `AGENTS.md`.

## Status
The owner answered the CTO review's decisions on 2026-12-07, including **D-11: accept the PRD refinements A1–A5** (decisions log OD-02). Every ADR below was then amended in place and is **Accepted (2026-12-07)**. ADR-0018 is accepted **as deferred**: it records an exit path, not work to do now.

Release names follow the lean plan (OD-03): **Step A** (server setup + G0a device test), **v0.1** "Watch" (static web app only; Caddy serves production and staging), **v0.2** (the companion service: whole-catalogue search, phone-to-TV handoff), **Later** (what the PRD called R2 and R3). The product is **Salon** (OD-04).

| ADR | Title | Status |
|---|---|---|
| [0001](0001-content-free-household-only-player.md) | Content-free, household-only player | Accepted (2026-12-07); item 7 amended, OD-21 (AM-29, AM-47) |
| [0002](0002-monorepo-and-shared-core.md) | Monorepo with a shared, framework-free core | Accepted (2026-12-07) |
| [0003](0003-client-side-first-with-optional-server.md) | Client-side-first; the server hosts the app and offers optional services | Accepted (2026-12-07) |
| [0004](0004-source-provider-plugin-interface.md) | Pluggable sources behind `SourceProvider` | Accepted (2026-12-07) |
| [0005](0005-player-abstraction-and-capability-table.md) | Player abstraction, platform engines and the capability table | Accepted (2026-12-07); table values revisited after Gate 0; the picture under the page (AM-47) |
| [0006](0006-input-focus-and-back-navigation.md) | Input, focus and Back navigation | Accepted (2026-12-07); key maps revisited after Gate 0; no history trap in the Android app (AM-47) |
| [0007](0007-local-data-and-caching-strategy.md) | Local data and caching | Accepted (2026-12-07) |
| [0008](0008-data-worker-for-provider-io.md) | A data worker for provider I/O | Accepted (2026-12-07); data runtime per profile fixed after G0a |
| [0009](0009-delivery-per-device.md) | Delivery per device | Accepted (2026-12-07); the Android app replaces the launcher (AM-47) |
| [0010](0010-home-server-services.md) | Home server services | Accepted (2026-12-07) |
| [0011](0011-whole-catalogue-search-index.md) | Whole-catalogue search index (and the companion memory budget) | Accepted (2026-12-07) |
| [0012](0012-phone-to-tv-account-handoff.md) | Phone-to-TV account handoff | Accepted (2026-12-07); amended for several accounts, OD-16 (AM-24) |
| [0013](0013-no-secure-context-baseline.md) | No secure context; Chromium 79 is the oldest engine supported | Accepted (2026-12-07) |
| [0014](0014-ui-runtime-preact.md) | Preact is the UI runtime (Preact 10; 11 only if G0b needs it) | Accepted (2026-12-07) |
| [0015](0015-toolchain-and-build-floor.md) | Toolchain and build floor (pnpm 12, Node 26, TypeScript 6, Vite 8, Chromium 79 enforcement, lean gates) | Accepted (2026-12-07) |
| [0016](0016-companion-server-stack.md) | Companion server stack (Node 26 from NodeSource, Fastify 5, Valibot, Rolldown, systemd, Caddy) | Accepted (2026-12-07); the bundle's name amended (AM-25) |
| [0017](0017-build-vs-buy-runtime-pieces.md) | Build vs buy for small runtime pieces | Accepted (2026-12-07) |
| [0018](0018-https-mode-deferred.md) | HTTPS mode (deferred) | Accepted as deferred (2026-12-07) |
| [0019](0019-content-languages.md) | Content languages: category classifier, track preferences, Arabic-aware search | Accepted (2026-12-07) |
| [0020](0020-several-accounts-together.md) | Several accounts together: other sources, grouped Live TV and "All accounts" (OD-14 item 4, OD-15) | Accepted (2026-12-20); proposed 2026-12-19, amended for OD-15 (AM-23) and with round 15's findings (AM-26) |
| [0021](0021-android-app.md) | Salon as an Android app, for the TV and for the phone: web screens in the APK, Android's player under them | Accepted (2026-12-22) by the owner; the TV is measured (`AND-00`, `UI-21`): web screens there too (AM-30, AM-44, AM-62); the bridge's contract (AM-47) |
| [0023](0023-tv-screens-in-compose.md) | The TV's screens: web lists rebuilt first, Compose over our TypeScript core as plan B | Accepted (2026-12-25), closed by the web lists: `UI-21` passes on the owner's TV (AM-62); plan B isn't started |
| [0024](0024-salon-categories.md) | Salon's own categories: a language and a theme over every account; TMDB on the home server for what the provider leaves empty | Accepted (2026-12-25); what to do is the owner's (OD-29 to OD-31), how is the design of `US-72` and `CMP-06` |

**Numbering:** the next free number is **0025** (0022 is taken by the draft #88, 0024 by `US-72`'s design).

## How ADRs change
- **Small amendments are made in place:** the decision text is replaced (never left in two versions), the ADR gets a row in its own "Amendments" section, and the change is listed in the table below. The decisions log keeps the owner's decisions only.
- **Reversing a decision needs a new ADR** that supersedes the old one. The old one's status becomes "Superseded by ADR-XXXX".
- An ADR is "Proposed" until the owner (or, for purely technical choices, the tech lead) accepts it.

## Amendments
AM-01 to AM-20 are dated 2026-12-07, after the owner's answers (OD-01 to OD-05) and the CTO review ([`08-cto-review.md`](../08-cto-review.md)). Later rows give their own date.

| ID | ADR | Change | Closes |
|---|---|---|---|
| AM-01 | all | Status set to Accepted (2026-12-07); precedence rule added at the top of this README | B-2, OD-02 D-11 |
| AM-02 | all | Product name **Salon** and its identifiers: `salon-library`/`salon-cache`/`salon-diag`, `salon.boot`, package scope `@salon/`, lint prefix `salon/`, `salon-media`, `/srv/salon`, `SALON_`, `SalonHost`/`SalonLauncher/1` | OD-04 |
| AM-03 | all | Release names Step A / v0.1 / v0.2 / Later replace R1 / R2 / R3; v0.1 is Caddy only, the companion arrives in v0.2 | OD-03 |
| AM-04 | 0003 | v0.1 has no companion: `/api/*` → 404, read by the client as "no companion"; search and handoff in v0.2 | OD-03 |
| AM-05 | 0004 | Device guard for huge categories (`maxCategoryBytes`, `CATEGORY_TOO_LARGE`, paged companion endpoint in v0.2); no circuit breakers | m-11, M-4 |
| AM-06 | 0005 | LG browser formats UNVERIFIED until G0-1; track preferences applied after load per engine | C-13, m-7, OD-01 |
| AM-07 | 0006 | A2 accepted (app stack + one trap entry); index-based focus in rows, lists and grids, geometry only in small free-form zones from rectangles measured once per layout | C-7, C-8, m-5 |
| AM-08 | 0007 | Three databases renamed `salon-*`; sync keeps `updatedAt` and tombstones only, no `changesSince`/`applyRemote` code; content-language data is library data | C-9, M-4, OD-01 |
| AM-09 | 0008, 0017 | One data runtime per device profile after G0a; in-process path only as a test transport; parity gate dropped if GA-1 passes on both TVs | M-4 |
| AM-10 | 0009 | CHiQ launcher is the default route; LG go criteria and packaged-app fallback; four origins; staging sees the QA account only; `buildId` = `YYYYMMDD-HHMM-<sha>`; promote without rebuilding; test-mode builds never reach production | C-5, C-10, C-11, M-6, M-7, D-2, D-8, D-9 |
| AM-11 | 0010 | Caddy listens on all addresses (exposure by firewalls and the `Host` allowlist); gzip only; production `:80` and staging `:8080` sites; `/probe/` and its beacon; templated companion `prod`/`staging` in v0.2 with the QA sink in staging only; relay uses VAAPI | B-1, C-2, C-4, C-12, C-14 |
| AM-12 | 0011 | The one companion memory budget table; builds in `worker_threads`; CI benchmark on the generated 71k + 8.5k catalogue; index keyed on host + catalogue fingerprint if G0-9 passes; paged category endpoint | C-1, M-2, m-10, m-11 |
| AM-13 | 0012 | Handoff by 2-second polling only; long-poll, `flush_interval -1`, GA-8 and GI-6 dropped | M-4 |
| AM-14 | 0013 | Engine floor confirmed from the G0a probe's user agent; HTTPS trigger points to ADR-0018 | D-7, D-14, M-8 |
| AM-15 | 0014 | Preact 10 by default; Preact 11 only if G0b proves it's needed | M-5 |
| AM-16 | 0015 | Versions: newest release at least 14 days old, pinned in `toolchain-lock.md`; TypeScript 6 only; lean per-PR, nightly and release gates; four safety lint rules; no lefthook or commitlint; git-cliff at release only | C-2, M-4, M-5 |
| AM-17 | 0016 | Node from NodeSource apt, one major, only from v0.2; templated units; memory from the ADR-0011 table; no long-poll proxy settings | C-1, C-6, M-2, M-4 |
| AM-18 | 0018 (new) | HTTPS mode (deferred): Tailscale certificate, same-origin proxy, origin migration by export/import, 5–8 agent-days (UNVERIFIED), trigger defined | M-8, D-14 |
| AM-19 | 0019 (new) | Content languages: `CategoryLanguageClassifier` with rules as data and per-host overrides; track preferences FR → AR → EN / AR → FR → EN; Arabic-aware search normalisation. §4 then aligned with PRD US-63 and UX §4.17: **Settings → Content languages**, review groups **Your languages / Not sure / Other languages** (03 §4.10 too) | OD-01; 07 §14 item 6 |
| AM-20 | 0009 | CHiQ launcher: cleartext allowed for every host (`base-config`), because the provider's API, stream hosts and posters are plain HTTP on hosts the user types; the origin rule is enforced in code (`shouldOverrideUrlLoading`, `SalonHost` only on the stored origin); the stored address is production for the household and staging for G0b and QA. §4: the production site refuses `/r/*/index.html`, so a test-mode build can't be opened on a production origin | Tech-lead review; M-6; D-8 |
| AM-21 | 0019, 0011 | 2026-12-08. The Arabic-aware normaliser moves from `core/search/normalise.ts` to `core/domain/text/normalise.ts`, because the classifier in `core/domain/language/` calls it and `domain` imports nothing outside itself (03 §3.1 rule 1). `core/search` keeps the matching and the ranking and imports the normaliser from `core/domain`. No dependency-cruiser exception. ADR-0011 decision 3 and its benchmark trigger follow | BE-1/BE-2 review of PR #13, nit 8 (TL ruling) |
| AM-22 | 0017 | 2026-12-09. lucide-static leaves the "Bought" table: the 45 icons are self-drawn in `packages/ui/src/icons` (`UI-02a`), so the icon sprite is listed under "Built in house" and no build-time sprite tool (`tools/build-icons.ts`) is needed. The catalog entry and the `toolchain-lock.md` pin go in the same PR. The `Icon` names stay; bringing Lucide back needs a new pin under ADR-0015 §1 and a TL review. Drafted by OPS in `CHORE-M1a`; accepted when the TL approves that PR | PR #35 (`UI-02a`); BE-2 review of PR #46, note 6 |
| AM-23 | 0020 | 2026-12-20. Accepted, and amended for the owner's answers (OD-15): the account chooser on the header's chip with "All accounts" first and the default, one account chosen = that account in use, the view kept per device (§9); Home's rows from every taking-part library (§10); Movies and Series before the companion as one rail across the accounts and one account's grid at a time (§11); another account's catalogue through `AccountCatalogues` and routes with `acc` (§12). Open questions 1, 3 and 4 closed; 2 ("Ask me") stays open. §8 adds round 14's items. `DOC-0020` | OD-15; ADR-0020 open questions |
| AM-24 | 0012 | 2026-12-21. Several accounts in one handoff: the envelope is v2 with a list of 1 to 20 accounts (v1 was never sent), the `PUT` body limit goes from 8 to 32 KB, 16 open codes at most per instance; the phone ticks saved accounts, with "All"; the TV checks each one and the person keeps all or some; the same server and user name updates the saved account; Replace is no longer the default but an unticked offer for an account that is out; everything is hidden while `capabilities.features.handoff` isn't true. The protocol, the 10 minutes, read-once, memory-only and the rate limit don't change. `HandoffEnvelope` needs a contract PR before `CMP-02`. `DOC-0012b` | OD-16 item 2 |
| AM-25 | 0016 | 2026-12-22. §2 names the companion's bundle `dist/companion/server.mjs` (was `dist/companion.mjs`), as `CMP-01` builds it and as `salon-activate` and the systemd unit expect it. A name only; the decision doesn't change. Drafted by OPS in `CHORE-INF7-DOCS`; accepted when the TL approves that PR | PR #43 (`CMP-01`), question 3 |
| AM-26 | 0020 | 2026-12-22. Home and the film and series rails under "All accounts", as `CORE-11c` and `CORE-19f` built them: Up next also takes a series whose last episode is watched (§10.2); each taking-part library is read whole (§10.8); the **From:** switch shows from two sources on, not two accounts, and a chosen source stays chosen when the account in use changes (§11.2). No decision is reversed. `DOC-R15` | PRs #56 and #58, open points for the TL |
| AM-27 | 0012 | 2026-12-22. §11: a 502 counts as no companion too, and the page behind the address `#/send` says that sending needs the home server | #51, #61 |
| AM-28 | 0012 | 2026-12-22. The contract that AM-24 asked for is made: `HandoffEnvelope` and `HandoffEnvelopeSchema` in core are version 2 with a list of 1 to 20 `HandoffAccount`, and `HttpRequest.method` takes `PUT`. The temporary copies of `CMP-02` and `CORE-17` are gone, and nothing changes on the wire. No decision is reversed. `CORE-01c` | #46 and #49, "Contract change needed" |
| AM-29 | 0001 | 2026-12-22. Item 7: films and episodes may be kept on the phone, on the phone only, once an ADR has chosen the way; recording stays parked | OD-21 |
| AM-30 | 0021 (new) | 2026-12-22. Accepted by the owner. What it changes in ADR-0001, 0002, 0005, 0006, 0009, 0013 and 0018 is listed in its Consequences; those texts changed with `AND-01` (AM-47). |
| AM-31 | 0011 | 2026-12-23. Decision 1 made exact: the index ID comes from the host and the user name until G0-9 is measured; what a second caller gets, and a cancel; the file holds the matcher's rows as it uses them and the items in compressed blocks, because one JSON row per title doesn't fit the 100 MB of decision 6. No decision is reversed. Drafted by BE-1; accepted when the TL approves the design PR of `CMP-03a` | `CMP-03a`, `server/companion/src/modules/search-index/DESIGN.md` |
| AM-32 | 0011 | 2026-12-23. The contract that `CMP-03a` asked for: `IndexStatus.step`, `IndexStatus.error` and `CompanionClient.index.cancel`. No decision is changed. `CORE-01e` | `docs/briefs/CMP-03a.md` §3; the TL's review of #91 |
| AM-33 | 0011 | 2026-12-23. Decision 1 said that a build out of memory never ends the process. It can: a list of millions of tiny values gets past a worker's limit. The text says so now, and what the companion does after such an end. A worker or a child process is still the TL's to decide, before `CORE-16`. No decision is reversed. Drafted by BE-1; accepted when the TL approves #100 | The review of #98; `server/companion/src/modules/search-index/DESIGN.md` §6 |
| AM-34 | 0011 | 2026-12-23. One search over several accounts: a result carries its `rank` (`SearchHit.rank`, contract); one request per account; a build is asked for only while Search is open, until the owner has tried one beside a film (OD-23 item 2). Decision 6's one resident index changes with `CMP-03b`. Drafted by the TL with BE-2; accepted when the design PR of `CORE-16` is approved | `CORE-16`, `packages/core/src/app/search/DESIGN.md` |
| AM-35 | 0020 | 2026-12-23. Search covers every taking-part account from its first day (§5, §9.4, §9.6), where the ADR kept it to the account in use until the companion's step 3 | `CORE-16`; OD-23 item 1 |
| AM-36 | 0011 | 2026-12-23. Decision 6 allowed one resident index per instance; the resident indexes now share one budget of 100 MB, the longest unused dropped first, so that a search in every account opens no file again. Staging keeps none when a build starts. Decision 2 says that one request searches one index. ADR-0020 §5 waited for it. Drafted by BE-1; accepted when the TL approves #104 | `server/companion/src/modules/search-index/DESIGN.md` §12; OD-23 item 1 |
| AM-37 | 0011 | 2026-12-23. The worker or child process that AM-33 left open: the worker. An answer that would need more memory than the worker has is refused before it is parsed, and so are more categories than the file's header holds: the lists known to have ended the process are failed builds now. A child process would need the same check, because its memory counts for the unit too. No decision is reversed. Drafted by BE-1; accepted when the TL approves the pull request of `CHORE-CMP-16` | `CHORE-CMP-16`; `server/companion/src/modules/search-index/DESIGN.md` §6 |
| AM-38 | 0020 | 2026-12-23. One card per film and per series across the accounts, joined on the device within a bound (new §13), where §5 and §11.6 kept it for the companion. One rule of what a card is, for the grids, the search and Home; automatic switching keeps `exact`. A copy of the card that a person chooses plays as the item chosen, with its own record; a copy named 4K is tried first, and the same account's next one follows when it doesn't start (§3.9). Drafted by the TL with BE-2; accepted when the design PR of `CORE-20` is approved. | OD-24, OD-25, OD-26; `packages/core/src/app/sources/cards/DESIGN.md` |
| AM-39 | 0004, 0011 | 2026-12-23. A category past the byte guard is read from the companion's pages by the `CatalogueRepository`, not by a decorator around the provider, which the oversize marker would keep from being called. All pages at once, up to the number of titles that the guard lets through | `CMP-05`; `docs/briefs/CMP-05.md` §4 |
| AM-40 | 0011 | 2026-12-24. An index file says which rules made its titles and its language tags. One made by other rules counts as out of date, as one of more than 6 h does: it answers until the next build that a device asks for | `CHORE-SEARCH-17`; `server/companion/src/modules/search-index/DESIGN.md` §3, §5 |
| AM-41 | 0011 | 2026-12-24. The contract that `US-64`'s design asked for: `CompanionClient.index.titles` with `TitlesRequest` and `TitlesPage`, `ServerCapabilities.features.titles`, `ItemSummary.genre`. No decision is changed. Drafted by the TL, and accepted on 2026-12-24 (#132) | `packages/core/src/app/smart/DESIGN.md` §11; the design's pull request, #125 |
| AM-42 | 0011 | 2026-12-24. The index file has four lists more, which the smart categories ask: a title's rating, year, languages and genres, 5 bytes in all. It is format 2; a file of format 1 answers the search and the pages until its account's next build, which is due at once. The build's log counts what a provider's lists say. No decision is reversed and no limit changes. Drafted by BE-1; accepted by the TL on 2026-12-24 (#136), files of format 1 kept until their next build included | `US-64` PR 1; `packages/core/src/app/smart/DESIGN.md` §3 |
| AM-43 | 0011 | 2026-12-24. The route of the smart categories, beside the search: a filter asked of one index, 100 titles a page, under 100 ms (P95) and 50 KB, with the search's own rule of what a household hides. The benchmark judges the 100 ms. An index of format 1 answers 404 there. No decision is reversed. Drafted by BE-1; accepted by the TL on 2026-12-24 (#137) | `US-64` PR 2; `packages/core/src/app/smart/DESIGN.md` §5 |
| AM-44 | 0021 | 2026-12-24. `AND-00` has measured the TV; nobody passes every row. §1.5: the way out is now `UI-21` (the TV's lists and walls rebuilt on the web), then Compose. Two limits are set by us: 350 MB on this TV, on the highest reading of two hours (280 stays for a TV of 1 GB), and the frames by the decoder's count. Only `AND-01` and `INF-4a` may start before `UI-21`'s result. Drafted by the TL; accepted by the orchestrator. The texts that wait for `AND-01` (AM-30) still do | OD-28; `docs/qa/and-00-results.md`; ADR-0023 |
| AM-45 | 0011 | 2026-12-24. A smart category whose list stays on screen asks for the indexes that are missing, as Search does when it opens, by the same rules and with the same code. The owner decided it (OD-27). Drafted by BE-2, and accepted by the TL on 2026-12-24 | OD-27; `US-64` PR 3; `packages/core/src/app/smart/DESIGN.md` §6 |
| AM-46 | 0012 | 2026-12-24. One handoff carries 1 to 40 accounts instead of 20, and the `PUT` body may have 64 KB instead of 32: a household has 22. Made and accepted by the TL | `CHORE-SEND-19` |
| AM-47 | 0001, 0002, 0005, 0006, 0009, 0013, 0018, 0021 | 2026-12-25. What ADR-0021 changes in the others is written in their own texts: the way of the downloads (0001), `apps/android` and `packages/platform-android` (0002), `presentation: 'underlay'` and the second lock (0005), no history trap in the app (0006), one Android app instead of the launcher and the Capacitor APK (0009), the baseline holds in the app's page (0013), its exit path is the web's only (0018). ADR-0021 §4 and §5 are made exact by the contract. No decision is reversed that ADR-0021 hadn't. Drafted by the TL; accepted when `AND-01`'s pull request is approved | `AND-01`; `packages/core/src/ports/native.ts` |
| AM-48 | 0019, 0020 | 2026-12-25. Rules version 2 for a category's name: more ways to write a code, two codes at once, a name wholly in Arabic letters is Arabic, and so are films and series named in Arabic, whatever their country. A language never hides a favourite or what has been begun. And a category's key across accounts holds the country or the language when the tags don't say it: `TR \| Sports` and `DE \| Sports` were one category. Accepted by the TL | `CORE-18c` |
| AM-49 | 0001 | 2026-12-25. Item 5: one third party at run time, TMDB, asked by the home server only, with the owner's key: a film's title, its year or its TMDB number leaves the house, and nothing else. Without a key nothing is asked. In force with ADR-0024 | OD-29 item 3; `CMP-06` |
| AM-50 | 0011 | 2026-12-25. The contract that `CMP-06`'s design asked for: `ItemSummary.tmdbId`, for the home server alone. No decision is changed. Drafted by the TL with BE-1; accepted when the contract pull request is approved | `docs/briefs/CMP-06.md` §3; the design's pull request, #150 |
| AM-51 | 0020 | 2026-12-25. Another account's copy of a film or an episode is looked for by its title in the home server's index of that account (§2.4), and only then in the categories of the same key, which two providers rarely share. The finder never asks for a build; an account without an index that is up to date is "not looked at entirely". What the index gives starts by itself only when the two say the same language and year, or their categories have the same key (§2.3). After a failure, the accounts of another server come first, and one that didn't answer rests 5 min (§3.3). Drafted by BE-2; accepted by the tech lead | `CORE-21`; `docs/briefs/CORE-21.md` |
| AM-52 | 0011, 0024 | 2026-12-25. The contract that `US-72`'s design asked for: what Salon's own categories ask of the route of the titles, and `features.salonTitles`. No decision is reversed. Drafted by the TL; accepted when the contract pull request is approved | `docs/briefs/US-72.md` §3; the design's pull request, #150 |
| AM-54 | 0007, 0019 | 2026-12-25. The contract that `US-72`'s design asked for: `Category.about`, what a category's name says for Salon's own categories, set in the data worker with the language tags and kept with them in `salon-cache` under one version for both rules. No decision is changed. Drafted by the TL with BE-1; accepted when the contract pull request is approved | `docs/briefs/US-72.md` §3; ADR-0024 §3 |
| AM-55 | 0020 | 2026-12-25. Another account's copy is found fast even when some accounts don't answer (§2.4 item 4bis): the home server's indexes first, then three servers side by side and one account at a time on each, every request once and with 6 s to begin to be answered, in one look whoever asks. Offers show as they are found, and nothing on the panel moves (§3.4); Switch automatically starts 2 s after the first sure copy (§3.3). Without a category of the same key, a copy that says a second language that the other doesn't isn't sure: an Arabic film, and an English one with Arabic subtitles (§2.3). `LoadOpts` gets `answerWithinMs?` (§6). Drafted by BE-2; accepted when the contract pull request is approved | `CORE-21b`; `docs/briefs/CORE-21b.md` |
| AM-57 | 0011, 0024 | 2026-12-25. `TitlesRequest.alsoMarkedAdult`: a title that the provider marks as adult in an ordinary list is in the adult category, under the adult switch, and in no other. The tech lead accepted it with #162, whose author had already taken it out. No decision is reversed | `US-72` PR 5a; `docs/briefs/US-72.md` §3 |
| AM-62 | 0021, 0023 | 2026-12-25. `UI-21`'s rebuilt lists measured on the owner's TV: they pass where Salon shows them, and two hours over a video. The TV keeps web screens; Compose isn't started. The two rows over their limits, and why they don't decide, are in 0021 §1.5. |

## Template
```markdown
# ADR-NNNN: Title

- **Status:** Proposed | Accepted (date) | Accepted as deferred (date) | Superseded by ADR-XXXX
- **Related:** PRD and architecture references, other ADRs, owner decisions

## Context
## Decision
## Consequences
## Alternatives considered
## Amendments
| Date | Change | Reference |
|---|---|---|
```
