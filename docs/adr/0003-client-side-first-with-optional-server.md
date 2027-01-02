# ADR-0003: Client-side-first; the server hosts the app and offers optional services

- **Status:** Accepted (2026-12-07)
- **Related:** context §5–§6, PRD D1–D3, §3.3, §5.5; architecture §0, §0.3, §6.4; ADR-0010, ADR-0011, ADR-0012, ADR-0018; decisions log OD-03

## Context
- The provider's API sends `Access-Control-Allow-Origin: *`, so browsers can call it directly.
- Streams answer with a 302 to a per-request token. They're watched on one connection per account.
- The owner decided the first release is a web app hosted on the M920q (context §6), so from v0.1 **the server is needed to load the app**.
- The lean plan (OD-03) ships v0.1 with a **static server only** (Caddy). The companion service arrives in v0.2.
- A later Android APK should work when the server is off.
- Some valuable features only make sense on a server: whole-catalogue search without 24 MB downloads, phone-to-TV handoff, sync, the MKV relay.

There were two options. A "thick server" (a backend-for-frontend that proxies everything) or a "thick client" (all logic on the device, the server optional).

## Decision
1. **All product logic runs on the device.** Accounts, catalogue loading and caching, content-language filtering, playback, library, errors. **Devices talk to the provider directly**, for the API and for streams. Video never passes through the server (unless the HTTPS mode of ADR-0018 is ever triggered, or through the relay, Later).
2. **The server has two roles:**
   - **(a)** Static hosting of the web build. Required from Step A (the G0a probe) and v0.1, served by Caddy, with a production and a staging channel (ADR-0010).
   - **(b)** **Optional companion services**, each one a module that is advertised in `GET /api/v1/capabilities` and gated on the client:
     - v0.1: **none.** There is no companion process. `/api/*` answers 404, and the client treats a 404 on `/api/v1/capabilities` as "no companion" (the same code path as "companion unreachable", without background re-probes).
     - v0.2: search index (with a paged category endpoint, ADR-0011) and handoff (ADR-0012)
     - Later: sync, relay, catalogue cache, EPG, image proxy
3. **Every companion feature has a defined fallback** (architecture §6.4):
   - search falls back to the categories cached on the device
   - handoff is disabled, with an explanation
   - huge categories fall back to a warning on TV profiles (ADR-0004 §7)
   - sync falls back to per-device data plus export/import
   - the relay falls back to an external player
   - the catalogue cache falls back to loading from the provider
4. **The static server and the companion are separate processes**, so a companion crash never stops the app loading.
5. **Credentials reach the server only for a feature that needs them**, and they're held **in memory only** (OD-02 D-10). Storing them needed the owner's approval and an ADR: both are there for part 1 of [ADR-0025](0025-salon-anywhere.md) (OD-37). **Until its row 6 is delivered, in memory only holds.**

## Consequences
- **Positive:**
  - v0.1 needs no server code at all: the household gets the TVs working sooner (OD-03).
  - A later APK works with the server off.
  - The server stays small: one LXC (CT 110, 2 cores, 1536 MB, shared by production and staging).
  - No home upload bandwidth is used for video.
  - Credentials touch the server only briefly.
  - A broken service degrades one feature, not the app.
- **Negative:**
  - Devices must handle the provider's quirks and their own caching, so the client is more complex. The shared core and the data worker contain that complexity.
  - Weak TVs do some work a server could do. Budgets, per-category loading and the huge-category guard keep it bounded.
  - In v0.1 there is no search across the whole catalogue and no phone-to-TV handoff (they arrive with the companion in v0.2).
- **Follow-up:**
  - Sync (Later) builds on the library records, which already carry `updatedAt` and tombstones from v0.1 (ADR-0007).
  - The catalogue cache will be a **decorator around `SourceProvider`** (server first, provider as fallback), so no feature changes. The v0.2 paged category endpoint uses the same decorator shape.

## Alternatives considered
- **A backend-for-frontend that proxies the API and streams:** rejected. Every byte of video would use the home connection. It would also concentrate credentials on the server and make the server a hard dependency for every feature. It remains the designed exit if plain HTTP ever stops working ("HTTPS mode", ADR-0018, `SRV-12`).
- **No server code ever (static files only):** rejected beyond v0.1. Searching 71k films on a weak TV and typing passwords with a remote are the two worst pains (PRD D2, D3); v0.2 fixes them.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Release slicing per the lean plan: v0.1 has no companion (Caddy only, `/api/*` → 404, treated as "no companion"); search index and handoff move to v0.2; sync, relay, catalogue cache, EPG and image proxy are Later. CT sizing now 2 cores / 1536 MB. The BFF alternative points to ADR-0018. | OD-02 D-4, D-10, D-14, OD-03, CTO M-8 |
| 2027-01-02 | §5: a login may be stored on the home server, sealed, once row 6 of ADR-0025 is delivered (its part 1, accepted). §1 doesn't change: devices talk to the provider directly, and no video passes through the server. Part 2 of that ADR, which would change it, is only proposed. | OD-37; ADR-0025; AM-88 |
