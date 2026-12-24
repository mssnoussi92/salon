# ADR-0004: Pluggable sources behind `SourceProvider`

- **Status:** Accepted (2026-12-07)
- **Related:** PRD E2, `ACC-10`, `ACC-12`, US-26 AC4, US-55 AC6; research §2.7, §2.10–§2.13; architecture §3.4.2, §4.3, §8.1; ADR-0011, ADR-0018; CTO m-11, M-4

## Context
- v0.1 and v0.2 support Xtream Codes only. M3U and Stalker come Later. Some providers only offer M3U.
- Xtream JSON is loosely typed and differs between panels: numbers sent as strings, `[]` sent instead of `{}`, base64 EPG text, duplicate field names.
- Stalker needs headers that browsers can't set (`Cookie`, `User-Agent`), so it needs native HTTP or a server proxy.
- The PRD requires the UI to **hide** whatever the active source can't do.
- No device may ever download the unfiltered film list (24 MB). Xtream can't page a category, and the size of the largest single category is unknown until `GZ-03` measures it (UNVERIFIED that a 20k-item "All films" category exists).

## Decision
1. **`SourceFactory<Config>` + `SourceProvider`** (signatures in architecture §3.4.2):
   - A factory parses the config, recognises pasted text (smart paste), computes a credential-free `sourceKey` and creates providers.
   - A provider exposes:
     - `capabilities()`
     - `checkAccount()`, `listCategories()`
     - `listItems()`: **per category**, as an `AsyncIterable` of pages, which also fits paged and streamed sources
     - optional `getMovieDetail`, `getSeriesDetail`, `getNowNext`
     - `resolvePlayback()`, which builds the **original** URL and is never cached
     - `secretsForRedaction()`
2. **Capabilities are declared, not discovered by trial and error:**
   - kinds, movie/series detail, now/next (`yes`/`no`/`probe`), full EPG, catch-up, account status
   - live formats, transport needs, whether the server can index it, maximum connections
   - Feature modules declare `requires`, and the shell hides what isn't met.
3. **The adapter owns every quirk.** Everything above it sees clean, typed domain objects. All IDs are strings, missing values are `undefined`, times are UTC milliseconds. Bad items are skipped and counted. Fields outside the model (`direct_source`) and image URLs containing credentials are dropped.
4. **The transport can be swapped.** Sources use the `HttpTransport` port:
   - browser `fetch` (v0.1)
   - native HTTP in an APK (Later)
   - a companion proxy for Stalker, or for the HTTPS mode (ADR-0018), Later

   The composition root picks one from `capabilities().transport`. The `RequestScheduler` wraps the transport with a **concurrency limit, priority lanes, timeouts and backoff**. **No circuit breakers** for now (CTO M-4): one provider, and the backoff already prevents retry storms. Add one only if a measured provider outage shows retry bursts.
5. **The full lists are only for the server.** `listAllItems()` exists only for the companion's index builder (v0.2). It throws when `deps.role === 'device'`, and the lint rule `salon/no-list-all-items-on-device` keeps it out of client code.
6. **A conformance suite** that every source must pass: paging, error codes, credential-free output, redaction, the role guard, the size guard. It runs alongside fixture tests for each quirk.
7. **Device guard for huge categories** (CTO m-11). Every device `listItems` request carries `maxBytes`, taken from the device profile's `limits.maxCategoryBytes` (capability data, architecture §3.7). The transport counts bytes while it reads the body (`Content-Length` when present, otherwise a streamed counter) and aborts as soon as the limit is passed, before parsing. The source raises `CATEGORY_TOO_LARGE` with the approximate size, and the cache remembers the category as oversize so the next visit shows the message without downloading again.
   - **The threshold is data, set by the tech lead from G0a heap numbers (GA-9).** Starting values (UNVERIFIED): TV profiles 4 MB (about 12,000 films at the measured ~340 bytes per item), iPhone 12 MB, desktop 32 MB.
   - **v0.1:** the category shows "This category is too big to open on this TV" with Back, and a hint to use a smaller category.
   - **v0.2:** when the companion has an index for the account, the same category opens through the paged index endpoint (ADR-0011 §7), read by the `CatalogueRepository`, so no screen changes. If the companion is down, the message suggests Search (`US-37`).

## Consequences
- **Positive:**
  - M3U and Stalker can be added without touching features.
  - The server reuses the exact Xtream adapter.
  - Quirks are fixed in one place.
  - Capability-driven UI keeps everything working with weaker sources.
  - A huge category can never crash a TV by surprise; the limit is a data change.
- **Negative:**
  - The interface must be designed before a second source exists, so there's a risk of guessing wrong. That's mitigated by modelling it on research §2.13 and on the shapes of M3U and Stalker, and an ADR is required to change it.
  - An `AsyncIterable` is a little more complex than returning an array.
  - A category just above the threshold can't be opened on a TV in v0.1 at all. Accepted: the alternative is a page reload or a crash.
- **Follow-up:** M3U parsing is one big file. It's parsed in the worker and cached per virtual category (architecture §8.1). `GZ-03` records the largest category per kind so the thresholds can be checked against the real catalogue.

## Alternatives considered
- **Hard-coding Xtream calls in repositories or features:** rejected. M3U would then mean a rewrite.
- **Normalising everything into an M3U-like flat list:** rejected. It loses VOD details and series structure.
- **A generic "provider SDK" (an existing Xtream client library):** possible inside the adapter if the tech lead finds a tiny, maintained one. The interface stays ours.
- **Streaming JSON parsing on the device for huge categories:** rejected for now. It keeps memory flat while parsing, but the resulting list is still too large to render and hold on a weak TV.
- **Circuit breakers in the scheduler:** deferred (CTO M-4).

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Release names (v0.1, v0.2, Later). Circuit breakers removed from the scheduler; concurrency limit, timeouts and backoff stay. New decision 7: device guard for huge categories (`maxCategoryBytes`, `CATEGORY_TOO_LARGE`, paged companion endpoint in v0.2). Lint rule renamed `salon/…`. Transport list mentions the HTTPS-mode proxy. | OD-03, OD-04, CTO M-4, m-11, ADR-0018 |
| 2026-12-19 | Decision 7's starting values revised as data (capability table v2), the text above unchanged: TV profiles 12 MB (from 4 MB), Android phones and tablets 32 MB in a family of their own (`android-browser`; before, they took the TV's limit); iPhone 12 MB and desktop 32 MB as before. `START_MAX_CATEGORY_BYTES` keeps the starting values: its TV value (4 MB) is the guard's fallback where no profile is known. UNVERIFIED on the devices until the owner's test. | OD-13, PLT-03b |
| 2026-12-23 | Decision 7, v0.2: the `CatalogueRepository` reads the companion's pages itself, instead of a `SourceProvider` decorator; it is the one that knows the oversize marker. The guard and the marker are unchanged. | `CMP-05`; AM-39; ADR-0011 §7 |
