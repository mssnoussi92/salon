# ADR-0018: HTTPS mode (deferred)

- **Status:** Accepted as deferred (2026-12-07). Plain HTTP is the baseline (OD-02 D-14). This ADR records the exit path and the trigger, so nobody has to design it under pressure.
- **Related:** ADR-0001, ADR-0003, ADR-0009, ADR-0010, ADR-0013; PRD `SRV-12`, G0-3, `LIB-08`; infrastructure §4.6; research item 8; CTO M-8, m-12 (d)

## Context
- Every Salon page is served over plain `http://` because the provider's API and streams are HTTP only, and an HTTPS page can't load HTTP media or API calls (mixed content; ADR-0013).
- Browsers are moving towards HTTPS by default. Google announced that Chrome would turn on "Always Use Secure Connections" by default for public sites in Chrome 154 (October 2026), with private addresses exempt. Whether the rollout happened as announced is UNVERIFIED. Whether `salon.<tailnet>.ts.net`, which resolves to `100.64.0.0/10`, counts as "private" for Chrome is **UNVERIFIED**. Per the announcement, a site visited regularly doesn't warn again.
- Safari tries HTTPS upgrades; the infrastructure answers port 443 with an instant reset, and `ts.net` isn't HSTS-preloaded (infrastructure §4.6), so today this costs nothing.
- An origin is scheme + host + port. Moving to `https://` creates a **new origin with empty storage** on every device.

## Decision
1. **Not now.** v0.1 and v0.2 stay on plain HTTP. The owner accepted a possible one-time warning on the laptop (D-14).
2. **Trigger:** HTTPS mode starts when **any target browser blocks a Salon origin, or warns on every visit** (not a one-time interstitial). The watch points are the G0a checks (desktop Chrome and Edge with default settings on both production origins, and Android TV browsers; CTO m-12 d) and every browser update on the devices.
3. **The design, when triggered** (tailnet origins first; the LAN origins stay HTTP while the TVs accept it):
   1. **Certificate:** `tailscale cert` for `salon.<tailnet>.ts.net`, renewed by a timer in CT 110. **This publishes the tailnet name through Certificate Transparency logs**; the owner accepts that, or renames the node to something non-identifying first. Caddy serves `https://salon.<tailnet>.ts.net` (and `:8443` for staging) with that certificate, tailnet only, nothing public (ADR-0001).
   2. **Same-origin proxy for the API and streams** through the M920q (`SRV-12`): a companion module that forwards `player_api.php` requests and stream requests to the provider, follows the 302 server-side, and streams the bytes back. It reuses the outbound guard (public addresses only), holds credentials in memory only (D-10), and keeps the single-connection rule (at most one upstream stream per account, like the relay). On the client this is the existing `HttpTransport` kind `companion-proxy` (ADR-0004 §4), and `resolvePlayback` returns a same-origin URL. No feature changes.
   3. **Images:** `https:` poster URLs load directly; `http:` ones go through the same proxy or fall back to the placeholder.
   4. **Origin migration:** on each device, export on the old origin and import on the new one (`LIB-08`, v0.2), or sync if it exists by then. The old origin keeps working until the household has moved.
   5. **Secure-context features** (service worker, `crypto.subtle`) may then be added progressively behind feature checks, never assumed (ADR-0013 §4).
   6. **The Android app isn't concerned:** all of this needs the home server, which that app must be able to do without. Its own way out is in [ADR-0021](0021-android-app.md) §2 (the same page at an `https` address of its own, pictures through the app, the library read back from its regular copy).
4. **Rough cost: about 5–8 agent-days (UNVERIFIED):** certificate and Caddy (0.5), proxy module, transport and tests (3–4), image handling (0.5–1), migration flow and QA on every device (1–2).

## Consequences
- **Positive:**
  - A known, costed way out if browsers stop accepting our plain-HTTP origins.
  - The seams it needs already exist (`HttpTransport`, `SourceProvider` decorators, export/import).
- **Negative (when triggered):**
  - Every stream passes through the M920q: home upload bandwidth when away, a second hop at home, and the server becomes mandatory for playback.
  - The tailnet name becomes public through Certificate Transparency.
  - Every device moves to a new origin once.
- **Follow-up:** G0a records the interstitial checks; the results go into `docs/09-gate0-results.md`.

## Alternatives considered
- **HTTPS now:** rejected. All the costs above, with no browser forcing it yet.
- **A private certificate authority on the LAN:** rejected. TVs can't easily install a root certificate, and the iPhone flow is awkward.
- **A public domain with a public certificate and split DNS:** rejected for now. It needs a domain, DNS challenges and more moving parts than Tailscale's built-in certificates, for the same mixed-content proxy work.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | New ADR (stub requested by the CTO review). | CTO M-8; OD-02 D-14 |
| 2026-12-25 | This exit path covers the web version only; the Android app has its own (ADR-0021 §2). The trigger and the design don't change. | `AND-01`; OD-22; ADR-0021; AM-47 |
| 2026-12-26 | Pointer only, no decision changed: OD-33 plans "Salon anywhere", a public `https` address behind a login, as the fourth of the next five features. Its own ADR will start from this design (the same-origin proxy, the origin migration) and replace what differs: a public domain in place of the tailnet's certificate, and the Android app included. Until it is accepted, this ADR holds. | OD-33 |
| 2027-01-02 | Pointer only, no decision changed: that ADR is [ADR-0025](0025-salon-anywhere.md). Its part 1, accepted, opens nothing and has no `https`. Its part 2, the public address, is only proposed: until the owner accepts it, this one holds whole. | OD-33, OD-37; AM-88 |
