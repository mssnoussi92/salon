# CORE-12: CompanionClient, lite (a 404 on `/api/v1/capabilities` means "no companion")

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 34; 07 §10: "M1, lite (404 = no companion)") |
| Priority, size | E; S |
| Lane, author | L3 Core domain and services; BE-2 (`core/app/companion`). The wiring in `apps/web` is a listed edit |
| Reviewer | A different agent (FE-1, who reads the store for `requires.server` later, or PLT); the TL (privacy: what goes to the companion) |
| Design PR first? | no: it implements the frozen `CompanionClient` port on the frozen `HttpTransport` and `ServerCapabilitiesSchema` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-19, from 07 §4.2 row 34, ADR-0003, ADR-0010, 03 §3.4.8, §4.1, §6.2 and the round's task; review: TL |
| Status | In review (PR #6) |

## 1. Goal
v0.1 has no companion: Caddy answers 404 for every `/api/*` path. The app still asks
`/api/v1/capabilities` once per start, so v0.2's features (handoff, search) appear on their own the day
a companion answers, with no client rewiring (03 §1 "`CompanionClient` behind `ServerCapabilities`").
Until then the answer is "no companion" and every feature that requires it stays hidden.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 34:** "`CompanionClient`, lite: reads `/api/v1/capabilities`; **a 404 means "no companion"**, and every companion feature stays hidden."
- **ADR-0003 (b):** "v0.1: **none.** There is no companion process. `/api/*` answers 404, and the client treats a 404 on `/api/v1/capabilities` as "no companion" (the same code path as "companion unreachable", without background re-probes)."
- **03 §3.4.8:** "In v0.1 `GET /api/v1/capabilities` answers 404, so `capabilities` stays `null` and every feature that `requires` the server is hidden." `ServerCapabilitiesSchema` is "read by `CORE-12` in v0.1".
- **03 §4.1:** the capabilities request runs in the background, "never blocks Home". **03 §6.2:** "Companion `/capabilities` … 2 s … background". **03 §5.7:** "The client reads `apiVersion` from `/capabilities` and disables any feature it doesn't understand."
- **The round's task:** a 404, a network error, a timeout or a body that does not validate all mean "no companion"; asked once at start, after the first paint, never blocking or delaying the first screen, with a short timeout, through the platform fetch transport; a read-only store the UI can read later (no UI change); never credentials or account data. Tests with a fake transport: 404, 200 valid, 200 malformed JSON, a timeout, a network error, and the app's start not delayed.

## 3. Contracts and types
Frozen, consumed as is: `CompanionClient`, `ServerCapabilities` (`core/ports/companion.ts`),
`HttpTransport`/`HttpRequest` (`ports/http.ts`), `ServerCapabilitiesSchema` and `parseWith`
(`core/schemas`), the op `probe-companion`, the code `COMPANION_UNAVAILABLE` (`domain/errors.ts`).
New, in `core/app/companion` (not a port):
```ts
interface CompanionClientDeps { http: HttpTransport; baseUrl: string | null; log: Logger }
interface CompanionClientLite extends CompanionClient {
  start(): Promise<void>;   // asks once; later calls return the same promise; never rejects
  dispose(): void;          // aborts an ask still running, drops its answer
}
```
The request: `GET /api/v1/capabilities`, `timeoutMs: 2000`, `maxBytes: 16000`, `priority: 'background'`,
`retry: 'never'`, `op: 'probe-companion'`, no header, no body, no query. Outcomes: any 2xx with JSON that
validates → the capabilities (unknown keys dropped, another `apiVersion` refused); anything else → `null`.
`handoff.*` and `index.*` reject with `COMPANION_UNAVAILABLE` (v0.2: CORE-17, CORE-16). `App.companion`
(`apps/web`) is the port, for the shell's `requires.server` later.

## 4. Doc sections that apply
- ADR-0003 (b), ADR-0010 §1–2: v0.1 is Caddy only, `/api/*` → 404; modules advertised in `/capabilities`.
- 03 §3.4.7 (`Platform.companionBaseUrl()`: "Web: same-origin `/api/v1`"), §3.4.8, §3.4.9 (`requires.server`), §4.1, §6.2.
- ADR-0013: no secure-context API; ADR-0015 / PRD §5.1: the 150 KB first-download budget.

## 5. Files and lane
- **May write:** `packages/core/src/app/companion/**`, `packages/core/src/app/index.ts` (one export).
- **Listed edits (apps/web):** `app.ts` (create, ask after the first paint, `App.companion`, stop), `companion.ts` (new: the web base URL, `afterFirstPaint`), `app.test.ts` (a 404 stand-in by default, the CORE-12 tests).
- **Must not touch:** `core/ports`, `core/domain`, `core/schemas` (no change needed), `core/data/api.ts`, `ui/**`, docs/07.

## 6. Dependencies
CORE-01 (the port and the schema), CORE-04d (the fetch transport, `Clock`), CORE-03 (`Logger`): all Done.

## 7. Test plan
- **Unit (core, fake transport and fake clock):** the request's shape (no header, body or query; 2 s;
  `probe-companion`); 404; 200 valid (unknown keys dropped); 200 not JSON; 200 JSON that doesn't
  validate (paths logged, never values); another `apiVersion`; 5xx; a timeout at 2 s; a network error;
  a cut or oversized body; asked once (no re-probe after any outcome); `start()` returns at once while
  the transport hangs; `dispose()` aborts and drops a late answer; no base URL; handoff and index reject.
- **Root (apps/web, happy-dom):** the app starts and shows its first screen while the companion never
  answers; the request is sent only after a frame; a 200 fills `App.companion.capabilities`, a 404 leaves it null.
- **Device (owner, staging):** nothing visible; Diagnostics shows one `companion: none` line per start.

## 8. Budgets
One request per start (~300 B answer; a 404 in v0.1), 2 s at most, after the first paint. The schema
check (Valibot) is a lazy chunk loaded only when a 2xx body arrives: v0.1 never downloads it, and the
first-download JS grows only by the client itself.

## 9. Privacy and safety notes
Same origin, no new host (US-58 AC1). The request carries nothing: no header, no body, no query, and the
fetch transport sends no cookie (`credentials: 'omit'`) and no Referer. Logs carry the outcome, the HTTP
status, the error code and the failing schema paths, never the body or a URL.

## 10. Out of scope
Re-probing (at 30 s, 60 s, … every 5 min while unreachable; on a return to Home, 03 §3.4.8, §6.2):
v0.2, with the first feature that needs it. Handoff and search calls (CORE-16, CORE-17). Gating screens
on `requires.server` (the shell, v0.2). The `createWebPlatform()` that will hold `companionBaseUrl()` (PLT).

## 11. Open points
- UNVERIFIED on devices: a `requestAnimationFrame` then a timer runs after the first paint (Chromium 79, iOS 16); a hidden tab asks only once it is shown.
- Plan correction for 07: 03 §6.2 lists the re-probe policy for v0.2; it belongs to the v0.2 item that first shows a companion feature (CORE-16 or CORE-17), not here.
