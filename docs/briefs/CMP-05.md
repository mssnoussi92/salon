# CMP-05: A category too large for the device, from the home server

| | |
|---|---|
| Release / milestone | v0.2 V2.2 (07 §5 row 12) |
| Priority, size | M; M |
| Lane, author | L4 Companion (the route) and L2 Core data (the device's side); BE-1 |
| Reviewer | The TL (07 DL-5; the amendment AM-39); FE-1 for the line in `apps/web/src/app.ts` |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-23, from 07 §5 row 12, ADR-0011 §7, ADR-0004 §7 and US-26; review: TL |
| Status | Done (#116) |

## 1. Goal
A category that the device refuses, because the provider's answer is above its limit, opens all the same when the companion has an index of the account: the same screen, the same order, the same sorting. Without an index the message of today stays. No screen, word or category that opens today changes.

## 2. Acceptance criteria (copied)
- **US-26 AC5:** "Given a category bigger than the device can safely load […], then the device stops downloading it before parsing and shows "This category is too big to open on this TV" with Back. It doesn't download it again on the next visit. From v0.2 such a category opens page by page through the home server instead."
- **ADR-0011 §7:** "`GET /api/v1/index/<indexId>/categories/<kind>/<categoryId>/items?offset=&limit=` returns `ItemSummary` pages (at most 500 per page) built from the rows."
- **From the task:** a page costs at most 100 ms on the server, and one or two blocks when the category's titles stand together. The order is the provider's. Never a full catalogue list on a device; the byte guard stays on. No build starts by itself. No contract changes.

## 3. Contracts and types
**Frozen, used as is** (`core/ports/companion.ts`):
```ts
interface CategoryItemsPage { readonly items: readonly ItemSummary[]; readonly total: number }
CompanionClient['index']['items'](indexId, kind, categoryId, page: { offset; limit }, signal?): Promise<CategoryItemsPage>
```
| `GET …/items?offset=0&limit=500` | When |
|---|---|
| 200 `{ "items": [{ …ItemSummary }], "total": 8021 }` | There is an index. A category it doesn't know has `total` 0; past the end `items` is empty |
| 404 `not-found` | No index, or none that can be read, or no such kind |
| 400 `invalid-body` with the fields' names | `offset` isn't a whole number from 0, or `limit` one from 1 to 500 |
| 429 | More than 1,800 pages a minute from one device (600 until `CMP-08` PR 6) |

**New, not contracts:** `CategoryPageQuerySchema` (`core/schemas`), `createIndexPages` (`core/data`), `CatalogueRepositoryDeps.listRefused`, `ConnectDataWorkerOptions.indexOf`.

## 4. Decisions of this item
1. **All pages at once, up to a bound,** not as the grid scrolls. The grid takes a whole list: A–Z, Recently added and Rating sort it, the hidden languages filter it, Back finds the focused title in it, and "next film" walks it. A window of a list could do none of that, and the screen would have to say so. So every one of these stays possible, and the screen says nothing new.
2. **The bound is in titles: `maxCategoryBytes` / 340,** ADR-0004's bytes per film. That is the longest list the guard lets through today: 35,294 titles on a TV or an iPhone, 94,117 on the others. What the pages leave out is the weight around the titles (a series has 1.8 KB of plot and cast in the largest list measured), which is what fills the guard. Above the bound: the message of today. The first page's `total` tells, so nothing else is read. Rule 5 stays: one category, never a kind.
3. **In the repository, not a decorator around the provider** (ADR-0004 §7 and 03 said a decorator). The usual case is a category refused last week, before the account had an index: its marker answers without asking the provider, so a decorator around the provider would never be called. The repository has the marker, and asks for the pages in both places. The provider isn't asked again while the marker lasts, as today.
4. **The index can be older than the category.** The device shows the list as the index has it: the newest titles are missing, and one that the provider removed is still there. That one fails as it does today, in its detail page or when it plays. The list is kept 12 h like any other; after that the provider is asked first, then the index again.
5. **How the worker knows the index:** the main thread has `Account.indexRef` and tells the worker with each category it opens. Nothing writes `indexRef` before `CORE-16`'s third pull request and `US-37`: until then no device asks for a page.

## 5. Files and lane
- **Writes:** `server/companion/src/modules/search-index/**`; `core/data/index-pages.ts` (new), `catalogue-repository.ts`; `core/worker/{runtime,serve,connect}.ts` and `index-place.ts` (new).
- **Listed edits:** `core/schemas/companion.ts` (L3, the query's schema), `core/search/source-host.ts` and `core/app/search/found.ts` (L3: `withOwnHost` moves so that both use it), a comment in `core/app/companion/index-calls.ts` (L3), `apps/web/src/app.ts` (L5, one option), 03, ADR-0004 §7, ADR-0011 §7 with AM-39.

## 6. Dependencies
`CMP-03a` and `CMP-03b` (merged), `CORE-04d` (the byte guard). `CORE-16` for the first real use. Gate 0: none; the largest lists measured are in docs/09 §2.7.

## 7. Test plan
- **The page** (`index-file.test.ts`): the provider's order while the matcher has the newest first; a title in two categories; every page once, the last one short.
- **The route** (`module.test.ts`): real builds through `inject()`: 200, 400, 404, 429, the 30 days, the log, an index whose build runs.
- **The device** (`index-pages.test.ts`, `catalogue-repository.test.ts`, `worker.test.ts`): no index, no request; the bound; the host put back; a page that fails; leaving the screen; the marker neither renewed nor lost.
- **Both together:** the list that the index gives of a category is the provider's own, title by title; a film in two categories, read from its second, has that one first in `categoryIds`, because the title's language and "next film" are read from the first.
- **By hand** (done, laptop, the test build with the companion and the mock, a TV's user agent): without an index, the message of today, and no second download on the next visit. With one, "34,661 films" from 70 pages, sorted A–Z, no list asked of the provider. A category of 37,551 films is above the bound: one page, then the message. No CSP violation.

## 8. Budgets
A page: 100 ms on the server. First download: 150 KB, and the data worker counts in it: 148.6 KB before, 149.7 KB after. No style.

**Measured** on `QA-04`'s 85,807 titles (build container, 351 categories, every page of the first 3,000 titles):

| How the provider's list lies | Blocks of a page, P50 / P95 / most | A page, P50 / P95 / longest |
|---|---|---|
| Category after category (the generator's) | 1 / 2 / 2 | 1.6 / 8.4 / 18 ms |
| By date added | 11 / 105 / 139 | 2.9 / 42 / 82 ms |
| In no order: the worst case | 12 / 106 / 140 | 6.1 / 47 / 87 ms |

All ten pages of the 5,000-title category take 112 to 148 ms together. So the file needs no second order.

## 9. Privacy and safety notes
Rules 5, 9, 12, 13. A page holds no login and `source.invalid` in place of the host; the device puts its own back. Neither side logs a title. The requests go to the app's own origin, and never wait among the provider's.

## 10. Out of scope
Asking for a build (`CORE-16`); "Try Search" in the message (`US-37`, which brings the screen it names); smart categories (`US-64`); saying how old the list is.

## 11. Open points
1. **TL:** a page doesn't say when its index was built, so no screen can say "as of Tuesday". It would be `CategoryItemsPage.builtAt`, a contract change; not needed for this item.
2. **UNVERIFIED:** how real whole lists lie (docs/09 has their sizes, not their order); the time on CT 110 and on the TV.
