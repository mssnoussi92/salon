# CORE-01: Contracts first (domain types, ports, error list, Data API, capability profile, launcher bridge)

| | |
|---|---|
| Release / milestone | v0.1 M0 (07 §4.1 row 15; exit criterion 3) |
| Priority, size | E; M |
| Lane, author | Contracts; TL |
| Reviewer | Design review: one agent from each consuming lane (BE-1 L2, BE-2 L3, FE-1 L5, PLT L7); the TL signs the freeze |
| Design PR first? | yes: this PR is the design PR (07 DL-5). Types, interfaces, type-level tests and the few pure helpers; no port implementations |
| Brief written by, date | TL, 2026-12-08; to be reviewed by the consuming lanes |
| Status | Done (PR #13, merged 2026-12-08): frozen on 2026-12-08 with the values of decisions-log OD-08, which replaced the G0a go/no-go (`GZ-08`); the lane reviews' changes (BE-1/BE-2, FE-1/FE-2, PLT) applied the same day, before the merge |

## 1. Goal
Give every lane the same contracts from M1's first day, so five agents can code against fakes: domain types and branded IDs, the ports of 03 §3.4, the closed `AppError` list, the store primitives, the Data API, the capability profile and the CHiQ launcher bridge. What Gate 0 would have decided takes the starting value OD-08 names, marked so the owner's device test can revisit it.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 CORE-01:** "**Contracts first:** domain types and branded IDs, `LangTag` and `Category.langTags`, `core/ports`, the closed `AppError` list (with `CATEGORY_TOO_LARGE`), `ReadableStore`/`derived`, the Data API (`DataClient`), `CapabilityProfile` (`limits.maxCategoryBytes`, `dataRuntime`, `backDelivery`), `TrackPreferences`, the `SalonHost` launcher bridge, companion API types (types only), Valibot stubs. **Frozen after `GZ-08`** and the TL's review."
- **07 §4.1 exit criterion 3:** "`CORE-01` is merged and frozen, approved by the TL and one agent from each consuming lane."
- **07 DL-5:** "`CORE-01` (ports, domain types, error codes, Data API, capability profile, launcher bridge) is frozen after the G0a go/no-go and the TL's review. It then carries what G0a decided (`dataRuntime`, `limits.maxCategoryBytes`, `backDelivery`)".
- **Check:** every value G0a would have decided carries an "OD-08 default; revisit after the owner's device test" comment (`grep -rn "OD-08 default" packages/core/src`), and the PR body lists them under "Values frozen by OD-08". No "G0a: decided at GZ-08" marker is left.
- **Check:** `packages/core` has no DOM and no lib newer than ES2020 (a type test proves `document` and `Array.prototype.at` are absent, and that `env.d.ts` gives only the Chromium 79 subset of `AbortController`, `URL`, `URLSearchParams` and `TextDecoder`); the lint rule `salon/no-raw-stream-url-log` still finds `PlaybackSource`, `Logger`, `Db`, `DbTx`, `SecretStore` by name.
- **Check:** `pnpm verify` is green.

## 3. Contracts and types (proposed in this PR; frozen with OD-08's values)
- `@salon/core/domain`: `ids/` (TL): `AccountId`, `SourceKey`, `LibraryKey`, `ItemKey`, `IndexId`, `DeviceId` (string brands), `sourceKeyOf()` (credential-free, `xtream:http://provider.example:8080`), `libraryKeyOf()`, `itemKeyOf()`, parsers that return `null`; `catalogue.ts` (`LangTag`, `Category.langTags`, `ItemSummary`, details, `Programme`); `account.ts`; `library.ts`; `language-prefs.ts` (`TrackPreferences`, defaults); `errors.ts` (the 19 codes of 03 §6.1, `OperationId`, `AppError`, `AppFailure`, `toAppError`); `result.ts`.
- `@salon/core/ports`: `SourceProvider`/`SourceFactory`/`PlaybackSource`, `HttpTransport`/`RequestScheduler`, `Logger`/`Redactor`, `Db`/`DbTx`/`StorageFactory`, `SecretStore`, `Clock`, `Lifecycle`, `InputSource`/`KeyMapProfile` (`backDelivery`), `PlayerEngine`, `ExternalPlayerPort`, `CapabilityProfile` (`limits.maxCategoryBytes`, `dataRuntime`), `PlaybackController`, `StreamLease`, `RouteSelector`, `Platform`, `SalonHost` (launcher bridge), companion types (v0.2, types only), `ReadableStore`.
- `@salon/core/data`: `DataClient`, `CatalogueRepository`, `LibraryRepository`, `Cached<T>`, `CacheRef`.
- `@salon/core/app`: `CatalogueService` (`app/catalogue.ts`, type only: screen models' way to the catalogue, built by `CORE-10`), and re-exports of the store helpers and of the Data API view types (`Cached`, `LoadOpts`, `CacheRef`, `Revalidated`), because `ui` may import `core/app` but never `core/data`.
- `writable()`, `derived()` in `ports/store.ts`, so `packages/focus` can use them (pure, no DOM; a `set` from inside a listener never lets a later listener end on an older value; an unsubscribe takes effect at once; `derived().get()` recomputes when a source changed, so it is never stale).
- `packages/core/src/env.d.ts`: the Chromium 79 subset of `AbortSignal`, `AbortController`, `URL`, `URLSearchParams` and `TextDecoder`, so `CORE-02`, `CORE-04a`, `CORE-04c` (now/next text), `CORE-06` and `PLY-01a` need no contract PR for them (03 §3.4.7). A `declare var` has exactly the lib.dom type (`URL` takes the lib's own where a DOM or WebWorker lib is loaded), so it merges with them.
- `@salon/core/schemas` (Valibot stubs; L3 owns the folder after this item): `ServerCapabilitiesSchema` (CORE-12), `HandoffEnvelopeSchema` and `SourceSecretsSchema` (v0.2), each tested against its port type in both directions; `parseWith()` returns a `Result` whose error lists failing paths only, never the input. `valibot` 1.5.0 is already pinned (toolchain-lock, catalog): not a new dependency, but the lockfile gains it (OPS reviews that hunk).
- The root `.` export of `@salon/core` is removed: a barrel would let `ui` reach `data` transitively. Import by subpath.

## 4. Doc sections that apply
- 03 §3.4 (ports), §3.5 (stores), §3.7 (capability table), §6.1 (error list), §6.6 (logging): the source of every signature. This PR writes the agreed differences back into 03 §3.4, §3.7 and §6.1 (reviewed with the code), so 03 and `packages/core` match.
- 04 §3 "Schemas" row and §7.3 (`unknown` at every boundary, parsed with Valibot).
- ADR-0002, 0004 (§5, §7 byte guard), 0005 (lease, routes), 0006 (Back), 0007 (library records), 0008 (Data API, worker), 0019 (`LangTag`, tracks).
- 07 §4.2 (Gate 0 outputs that feed `CORE-01`), DL-5.

## 5. Files and lane
- **May write:** `packages/core/src/{domain,ports}/**`, `packages/core/src/data/api.ts` and `data/index.ts` (Data API types), `packages/core/src/app/{index,catalogue}.ts` and their type test (the store helpers moved to `ports/store.ts`), `packages/core/src/schemas/**` (the stubs only), `packages/core/package.json` (exports and the `valibot` catalog dependency), `packages/core/src/env.d.ts`, this brief; `docs/03-architecture.md` §3.4, §3.7, §6.1 (TL: writing the contracts back), and the lines of §2.3 (who owns the history trap), §4.2 (replace in place) and §6.2 (Retry-After, concurrency, status refresh) that the lane reviews asked for; the `packages/core` row of `docs/04-tech-stack.md` §1.3 (what `env.d.ts` declares); `pnpm-lock.yaml` only through `pnpm install` for `valibot` (OPS lane: OPS reviews it).
- **Must not touch:** implementations in `core/sources`, `core/data`, `core/app` services, `platform-web`, `ui`, `focus`; capability **data** (PLT-03).

## 6. Dependencies
- FND-03 (Done). The freeze waited for `GZ-08`; OD-08 (2026-12-08) dropped the device sessions and the go/no-go, and gave the values: its settings table, with `docs/09-gate0-results.md` for the provider results (G0-4, G0-6, G0-8, G0-13, m-11).

## 7. Test plan
- **Unit (node, `core` project):** type-level tests (`expectTypeOf`, `@ts-expect-error`) for brands, `LangTag`, `PlaybackRoute`, `LogFields`, the Data API, the lease; runtime tests for the pure helpers: ID factories and parsers, `toAppError` (a fresh copy with the known fields only), `writable`/`derived` (nested `set`; `derived().get()` read from a source listener that runs first; a diamond), the `env.d.ts` globals, the `SalonHost` parsers, the schemas and `parseWith`. Placeholder hosts only (`provider.example`, RFC 5737/3849 addresses).
- **E2E, device checks:** none.

## 8. Budgets
None now: nothing in `apps/web` imports the core yet. `writable`/`derived` are a few hundred bytes; Valibot plus the schemas are about 1–3 KB (04 §2, estimate) once `CORE-12` imports them.

## 9. Privacy and safety notes
- `PlaybackSource.url` holds credentials: it comes back only from `DataClient.resolvePlayback`; `LogFields` takes scalars only, so a `PlaybackSource` can't be logged whole; `toAppError` returns a fresh copy of the known AppError fields only (never a message or another field, even from an Error shaped like an AppError); `parseWith` never returns Valibot issues (they carry the input).
- `sourceKey` is credential-free; secrets go in once, with `openSession`, and live in `SecretStore`.
- At risk: rule 4 (one stream: `StreamLease`), rule 5 (`listAllItems?` optional, server only; `maxCategoryBytes`), rule 6 (`env.d.ts` declares only Chromium 79 subsets, none of them a secure-context API), rule 12.

## 10. Out of scope
Port implementations, the other schemas (search and index bodies, the import file, settings: with their items, L3), app services, export/import types (v0.2), capability data (PLT-03).

## 11. Open points
Listed in the PR body (TL with each consuming lane). UNVERIFIED: every "OD-08 default" value on a TV or the iPhone (no device session ran); `evaluateJavascript` delivery of `SalonHost` events under the app's CSP.
