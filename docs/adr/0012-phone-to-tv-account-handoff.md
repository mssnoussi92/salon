# ADR-0012: Phone-to-TV account handoff

- **Status:** Accepted (2026-12-07). Ships as the **first item of v0.2** (OD-03).
- **Related:** PRD D2, US-05 (AC1–AC8), `ONB-05`, `SRV-19`, J2; architecture §4.7, §7.2; ADR-0010, ADR-0013; CTO M-4

## Context
- Trial accounts change every day. Typing a URL and a password with a TV remote is the worst moment in the journey (J1, J2). The owner calls daily trial replacement on a TV the biggest remaining pain after v0.1, so this is the first item of v0.2.
- The PRD wants a 6-digit code shown on the TV. The phone (or laptop) sends the account. The TV receives it within 3 s.
- The server keeps the account **in memory only**, delivers it once, deletes it after 10 min at most, and limits wrong codes to 5 per minute per address.
- US-05 AC8 (a Should) asks for end-to-end encryption, with the cost confirmed by the architect.
- Devices have no `crypto.subtle` (ADR-0013); only `crypto.getRandomValues` is available.

## Decision
1. **The protocol** (companion module `handoff`):
   - `POST /api/v1/handoff/sessions` (TV) returns `{ code, pollToken, expiresAt }`. The code is 6 digits; the `pollToken` is 128 random bits from the server.
   - `PUT /api/v1/handoff/sessions/:code` (phone) with the envelope returns 204. It returns 404 or 410 if the code is unknown or expired, and 429 when rate-limited.
   - `GET /api/v1/handoff/sessions/:code` (TV) with `X-Poll-Token` **answers at once**: 204 while nothing has arrived, or 200 with the envelope **once**, after which the slot is deleted.
   - **The TV polls every 2 s** until the envelope arrives or the code expires. Delivery takes at most about 2 s plus network time, which meets the 3 s target. **No long-poll** (CTO M-4): no 25 s requests, no `flush_interval -1` in Caddy, and Gate 0 checks GA-8 and GI-6 are dropped.
2. **Reading needs the poll token**, which only the TV has. Guessing a code can at most *send* an account to a TV, and the TV **checks every account it receives** with the provider before showing the check card.
3. **The envelope is versioned:** `{ v: 1, enc: 'none', account: { sourceType, nickname?, config, secrets } }`. It's held in a `Map` with TTL timers, never logged, and never written to disk. A server restart loses pending handoffs, which is acceptable.
4. **No end-to-end encryption for now.** The envelope field `enc` leaves room for `'x25519-xsalsa20poly1305'` (a NaCl sealed box to a key pair generated on the TV, with the TV's public key in the QR code) later, with no API change.
5. **The QR code** encodes `<tailnet-origin>/#/send?code=…`, using `appOrigins.tailnet` from `/api/v1/capabilities` of the same channel (production QR codes point at production, staging at staging). The TV also shows the code as text. Scanning opens **Safari** (whose storage is separate from the Home Screen app), so that page is for typing new details. To send a saved account, the phone uses Home Screen app → Accounts → Send to TV.

## Why no end-to-end encryption (US-05 AC8)
- **Cost:** about 1 day including tests, plus an 8 KB lazy chunk with a pure-JS X25519 implementation (`crypto.subtle` is unavailable).
- **Benefit is low here:**
  1. The same server receives the **same credentials in plain form** to build the search index (ADR-0011).
  2. The server **serves the app's JavaScript**, so a compromised server could simply ship code that skips encryption.
  3. The credentials already cross the internet in plain HTTP on every provider request.

  End-to-end encryption would mainly protect against **accidental** server logging, and that's addressed directly: no body logging, route templates in logs, QA checks of logs and disk (US-05 AC6).
- **Revisit** if credentials ever stop transiting the server for other features, or if HTTPS mode (ADR-0018) arrives.

## Consequences
- **Positive:** no typing on the TV; a simple, auditable protocol; plain short requests that every TV browser and proxy handles; delivery in about 2 s; nothing persisted.
- **Negative:**
  - Credentials sit in server memory for ≤ 10 min, and cross the home LAN in plain HTTP between the server and a TV. This is accepted for the household; the tailnet encrypts the phone's leg when it's away.
  - The TV sends one small request every 2 s while the handoff screen is open (at most 300 in 10 minutes). Negligible.
  - US-05 AC8 is deferred (PRD refinement A3, accepted by the owner).
- **Follow-up:** the QR code generator is a lazy chunk. Rate-limit and TTL behaviour is covered by QA tests (US-05 AC4, AC5).

## Alternatives considered
- **A TV-generated key plus E2E now:** deferred, for the reasons above.
- **Long-polling (25 s):** rejected for now (CTO M-4). It needs proxy settings and two extra Gate 0 checks to meet a target that 2-second polling already meets.
- **WebSockets or Server-Sent Events:** not needed for a one-off transfer. SSE is kept for sync presence (Later).
- **Reading the clipboard or using a local network discovery protocol:** reading the clipboard isn't possible over HTTP, and discovery protocols aren't available to web pages.
- **Storing accounts on the server and syncing them** (`SYNC-02`): Later, and only with the vault (Q5).

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted; first item of v0.2. Long-poll replaced by 2-second polling (GET answers 204 or 200 at once); `flush_interval -1`, GA-8 and GI-6 dropped. QR codes use the same channel's tailnet origin. A3 accepted. | CTO M-4; OD-02 D-11; OD-03 |
