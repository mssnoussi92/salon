# ADR-0008: A data worker for provider I/O

- **Status:** Accepted (2026-12-07). The default data runtime per device profile is fixed after G0a (GA-1, GA-9).
- **Related:** PRD `PERF-05`, `PERF-09`, US-26 AC4, US-55 AC3–AC4, §5.1 (no task over 200 ms on the TV); architecture §3.3; ADR-0017; CTO M-4

## Context
- On a Chromium 79 TV, `JSON.parse` plus normalising a 5,000-item category (1–2 MB) on the main thread blocks input for longer than the 200 ms task budget. It would also break the 100 ms focus target while the user scrolls.
- The PRD requires parsing anything over 500 KB in the background, and **at most 4 concurrent API requests per provider** across the whole app. That's simplest to enforce if one component owns every request.

## Decision
1. **One dedicated Web Worker (the "data worker")** hosts:
   - the source registry and the active `SourceProvider`s
   - the `RequestScheduler`
   - `CatalogueRepository` with the `salon-cache` database
   - the content-language classification of categories (ADR-0019)
   - now/next
   - the local fallback search (v0.2)

   The worker **fetches, parses and normalises**, so large strings never cross to the main thread.
2. **The main thread** keeps the UI, focus, `PlaybackController` and engines, which need the `<video>` element, plus `salon-library`, the `SecretStore` and the companion client.
3. **`DataClient` is a typed RPC facade** (request/response plus revalidation events). Only commands and **compact view items** (`ItemSummary[]`) cross the boundary.
4. **Credentials in the worker.** The main thread opens a session with the account's secrets, and the worker keeps them **in memory only** until `closeSession` or the page unloads. Stream URLs are built in the worker without any network call, through the RPC.
5. **One data runtime per device profile, chosen after G0a** (CTO M-4). Each capability profile declares `dataRuntime: 'worker' | 'main'` (data, architecture §3.7).
   - **If GA-1 passes on both TVs** (a worker with IndexedDB inside it works), every profile uses `'worker'`, and the in-process path stays **only as a test transport** (unit tests in Node). The worker/in-process parity gate is dropped.
   - **If GA-1 fails on a profile**, that profile alone uses `'main'`: the same Data API code on the main thread, with cooperative chunking. Only then does the parity test come back, for that profile.
   - There is no automatic runtime fallback at start-up: one tested path per device.

## Consequences
- **Positive:**
  - The main thread stays free for input and rendering.
  - The concurrency rule is enforced in one place.
  - The main heap stays small, holding only the open category.
  - The code is the same as in the companion server, because the core is platform-free.
  - One tested runtime per device, instead of two code paths that both have to work everywhere.
- **Negative:**
  - An RPC hop (a few milliseconds) on every data call.
  - A second JS heap (a few MB).
  - Errors and logs must be forwarded across the boundary.
  - Two threads use IndexedDB, but in different databases, so there are no conflicts over version upgrades.
- **Follow-up:** G0a measures the worker's memory while it parses a 5,000-item category (GA-9); the result also sets `maxCategoryBytes` per profile (ADR-0004 §7). G0b confirms the choice with the real build.

## Alternatives considered
- **Parse on the main thread in chunks (`setTimeout` slicing):** kept only as a per-profile fallback (decision 5). `JSON.parse` itself can't be sliced, so a 2 MB parse still blocks.
- **Worker plus an always-shipped in-process twin with parity tests on every PR:** rejected (CTO M-4). It doubles the testing for a failure that G0a can rule out once.
- **One worker per request:** rejected. It costs start-up time on each request and makes the global concurrency limit harder.
- **SharedWorker:** rejected. Each device runs a single tab; support is patchy on mobile Safari; it adds nothing.
- **Pushing parsing to the server:** that's the catalogue cache (`PERF-06`, Later), which needs stored credentials (Q5). The worker remains necessary when the server can't help.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Decision 5 rewritten: one data runtime per device profile after G0a; the in-process path is a test transport only; the parity gate is dropped if GA-1 passes on both TVs. Database renamed `salon-cache`. The worker also classifies category languages. | CTO M-4, OD-01, OD-04, ADR-0019 |
