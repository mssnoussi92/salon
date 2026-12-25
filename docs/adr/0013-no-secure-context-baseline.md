# ADR-0013: No secure context; Chromium 79 is the oldest engine supported

- **Status:** Accepted (2026-12-07). The engine floor is revisited when the G0a probe reports the LG TV's user agent and engine version (OD-02 D-7).
- **Related:** context §3 (HTTP only, HTTPS port broken), PRD §5.2, US-45 AC3, US-05 AC8; research TL;DR 3, 8; architecture §1.3; ADR-0009, ADR-0018

## Context
- The provider serves its API and streams over **plain HTTP**. Its HTTPS port returns Cloudflare 521.
- An HTTPS page can't load HTTP media or API calls (mixed content; Safari blocks them or upgrades them automatically). So every Salon page is served over `http://` from a LAN or tailnet address. That is **not a secure context**, so service workers, Cache Storage, `crypto.subtle`, `crypto.randomUUID`, the Clipboard API, Wake Lock, Web Push and `navigator.storage.persist`/`estimate` are unavailable.
- The oldest likely LG TV runs webOS 6, which is **Chromium 79**. The model is unknown until the G0a probe reports it. Chromium 79 lacks optional chaining, nullish coalescing, flexbox `gap`, `aspect-ratio`, `:focus-visible` and the logical CSS shorthands, among others.
- Browsers are moving towards HTTPS by default (Chrome's "Always Use Secure Connections", announced for public sites with private addresses exempt; UNVERIFIED whether a tailnet name counts as private, CTO M-8).

## Decision
1. **Design for no secure context on every platform**, including later shells, which share the code:
   - IDs and codes come from `crypto.getRandomValues`.
   - Keyed hashing (`indexId`) is done on the server.
   - There's no offline shell: content-hashed assets plus the HTTP cache, and `/version.json` for updates.
   - Copying uses a selectable text field.
   - Storage failures are handled through `QuotaExceededError` and an eviction canary.
   - **The Android app's page is one of these platforms** (ADR-0021 §2): it lives at an `http` address too, so the rules above hold there word for word. What Android itself offers (the Keystore, a screen that stays on, saving a file) comes by messages (`core/ports/native.ts`), never through a secure-context API.
2. **Detect before use.** Any API that may be missing (Media Session, Fullscreen, `requestVideoFrameCallback`, `requestIdleCallback`, `audioTracks`) is reached only through a feature check, with a fallback. The lint rule `salon/no-secure-context-api` flags secure-context-only APIs.
3. **Build floor:**
   - JS output is lowered for `chrome 79` and `ios_saf 16` (iOS version confirmed by the G0a probe's user agent). The Android app needs WebView 83 for its bridge (ADR-0021 §5); the code it shares keeps the floor of 79.
   - No blanket polyfill bundle. Targeted polyfills are added only for APIs we actually use.
   - CSS sticks to features Chromium 79 supports (architecture §1.3 table): logical **longhands** or a build-time transform for the shorthands, grid `gap`, and a focus ring driven by a class.
   - The build fails if the output contains syntax newer than the target (es-check, ADR-0015).
4. **Revisit triggers:**
   - If G0a shows a newer LG (webOS 22 or later, Chromium 87+), the floor moves up in the build configuration only (`.browserslistrc`).
   - If a target browser blocks our origin or warns on every visit, the deferred **HTTPS mode** (ADR-0018) is triggered. Secure-context features may then be added **progressively** behind feature checks, never assumed.

## Consequences
- **Positive:** one predictable baseline for all devices; no "works on desktop, breaks on the TV" surprises; the HTTP-only provider works directly.
- **Negative:**
  - No offline start: when the server is off, the web app can't load (accepted, Q13). The Android app can: its files are in the APK.
  - No Web Push.
  - Encryption of local data would be theatre, so it isn't done (PRD S2).
  - A few CSS conveniences are off-limits.
  - A one-time browser warning on the laptop is possible (accepted, OD-02 D-14).
- **Follow-up:** compatibility linting, a syntax check of the output and a Chromium 79 self-test run in CI (ADR-0015). G0a records any HTTPS interstitial on desktop Chrome and Edge and on the CHiQ WebView (CTO m-12 d).

## Alternatives considered
- **Serving over HTTPS (Tailscale certificates) and proxying the provider through the M920q:** deferred with a designed exit path (ADR-0018). Every stream would go through the home connection and the server would become mandatory.
- **Assuming a modern engine and fixing the TVs later:** rejected. The TV is the primary device (P1).

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. The floor is confirmed by the G0a probe's user agent instead of an owner answer (D-7). HTTPS is no longer just "parked": the revisit trigger points to ADR-0018. Lint rule renamed `salon/…`. Product name Salon. | OD-02 D-7, D-14; OD-04; CTO M-8, m-12 |
| 2026-12-25 | The baseline holds in the Android app's page too, and that page's floor is WebView 83. No rule changes. | `AND-01`; OD-22; ADR-0021; AM-47 |
