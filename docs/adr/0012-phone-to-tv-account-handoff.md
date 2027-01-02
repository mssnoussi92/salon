# ADR-0012: Phone-to-TV account handoff

- **Status:** Accepted (2026-12-07), amended 2026-12-21 for several accounts in one handoff (OD-16), 2026-12-26 for a TV that has no account yet (§8.1, OD-22) and 2027-01-02 for the Android app's phone that receives (§11, `AND-03e`). Built in **round 14**, before the rest of the companion.
- **Related:** PRD D2, US-05 (AC1–AC11), `ONB-05`, `SRV-19`, J2; architecture §4.7, §7.2; UX §4.3; ADR-0010, ADR-0013, ADR-0020; CTO M-4

## Context
- Trial accounts change every day. Typing a URL and a password with a TV remote is the worst moment in the journey (J1, J2). The owner calls daily trial replacement on a TV the biggest remaining pain after v0.1, so this is the first item of v0.2.
- The PRD wants a 6-digit code shown on the TV. The phone (or laptop) sends the account. The TV receives it within 3 s.
- The server keeps the account **in memory only**, delivers it once, deletes it after 10 min at most, and limits wrong codes to 5 per minute per address.
- US-05 AC8 (a Should) asks for end-to-end encryption, with the cost confirmed by the architect.
- Devices have no `crypto.subtle` (ADR-0013); only `crypto.getRandomValues` is available.
- **Since OD-16 (2026-12-20)** the household keeps several accounts (ADR-0020), and the owner wants to send **several at once**, with "All" as a shortcut. The TV checks each one, shows one row per account, and the person keeps them all or unticks some. A received account that is already on the TV updates it, and nothing saved on the TV goes without asking.

## Decision
1. **The protocol** (companion module `handoff`):
   - `POST /api/v1/handoff/sessions` (TV) returns `{ code, pollToken, expiresAt }`. The code is 6 digits; the `pollToken` is 128 random bits from the server.
   - `PUT /api/v1/handoff/sessions/:code` (phone) with the envelope returns 204. It returns 404 or 410 if the code is unknown or expired, and 429 when rate-limited.
   - `GET /api/v1/handoff/sessions/:code` (TV) with `X-Poll-Token` **answers at once**: 204 while nothing has arrived, or 200 with the envelope **once**, after which the slot is deleted.
   - **The TV polls every 2 s** until the envelope arrives or the code expires. Delivery takes at most about 2 s plus network time, which meets the 3 s target. **No long-poll** (CTO M-4): no 25 s requests, no `flush_interval -1` in Caddy, and Gate 0 checks GA-8 and GI-6 are dropped.
2. **Reading needs the poll token**, which only the TV has. Guessing a code can at most *send* an account to a TV, and the TV **checks every account it receives** with the provider before showing the check card.
3. **The envelope is versioned and holds a list** (amended for OD-16):
   ```ts
   { v: 2, enc: 'none', accounts: [{ sourceType, nickname?, config, secrets }, …] }   // 1 to 40 accounts
   ```
   - One account is a list of one: there is one shape, one schema and one TV screen. The order is the phone's (Accounts' order). The same server and user name appears once at most: the phone sends the first.
   - **Nobody reads a v1 envelope.** v1 carried one `account`. It was designed and never sent: no companion had shipped, and v0.1's client refused every handoff call (`CORE-12`). So v2 is the first version on the wire. The server answers 400 to any other `v`, and stores nothing.
   - **After a later change of version,** a phone and a TV can hold different builds for a while. A TV that can't read what it receives says so ("Reload Salon on both devices, then try again", UX §4.3.1) and saves nothing. A v3 decides at that time whether v2 is still read.
   - It's held in a `Map` with TTL timers, never logged, and never written to disk. A server restart loses pending handoffs, which is acceptable.
4. **No end-to-end encryption for now.** The envelope field `enc` leaves room for `'x25519-xsalsa20poly1305'` (a NaCl sealed box to a key pair generated on the TV, with the TV's public key in the QR code) later, with no API change.
5. **The QR code** encodes `<tailnet-origin>/#/send?code=…`, using `appOrigins.tailnet` from `/api/v1/capabilities` of the same channel (production QR codes point at production, staging at staging). The TV also shows the code as text. On the iPhone, scanning opens **Safari** (whose storage is separate from the Home Screen app), so that page is for typing new details. To send saved accounts, the iPhone uses Home Screen app → Accounts → Send to TV. On an Android phone the camera opens the browser that holds the accounts, so the page lists them (UNVERIFIED: the camera app can open another browser).
6. **Limits** (OD-16):

   | Limit | Value | Why |
   |---|---|---|
   | Accounts per handoff | **20** | The number of saved accounts Salon supports (US-06 AC2), so "All" always fits. The schema refuses 0 and 21 |
   | Body of the `PUT` | **64 KB** (was 8, then 32 KB); 413 above | A usual account is about 200 bytes, so 40 are about 8 KB. An account with every field at its limit (user name and password 256 characters each, a long address, a nickname) is about 1.2 KB, so 40 are about 48 KB |
   | Body of the `POST` | 1 KB (an empty JSON object) | It carries nothing; the JSON content type is the CSRF guard (03 §7.5) |
   | Open codes per instance | **16**; 503 above (the TV says the helper isn't responding) | A slot can now hold 32 KB. 16 slots are at most 512 KB, nothing beside the search index (ADR-0011). A household opens one or two |
   | Life of a code, read once, memory only, wrong codes | Unchanged: 10 min, once, never on disk, 5 per minute and per address | The rate limit counts codes, not accounts: one right code sends the whole list |

7. **The phone sends what the person ticked** (UX §4.3.2):
   - **Saved accounts:** Accounts → **Send to TV** lists them with checkboxes, and **All** ticks every one that can be sent. An expired, disabled or refused account can't be ticked: the TV couldn't keep it (US-04 AC3). The phone sends no check of its own; the TV checks each account.
   - **New details:** one account typed or pasted (a full provider link fills the three fields), checked on the phone first (`ONB-06`), then sent. Saving it on the phone too is a choice.
   - `#/send?code=…` opens the same screen with the code filled in.
8. **The TV checks, then asks, then saves** (UX §4.3.1); a TV that has no account yet doesn't ask (§8.1). Until the person presses **Keep**, the received accounts are in the page's memory only, and Back drops them.
   - One row per account, ticked when it answers as Active. Each is checked with its provider by the usual check (`ONB-06`: 10 s, never retried), up to 4 at once and one at a time per server, in the phone's order.
   - An expired, disabled or refused account can't be kept, and its row says why. A new one whose provider didn't answer comes unticked; the person can tick it ("save anyway", US-04 AC4), or check it again.
   - **Keep** saves the ticked rows, all or some, in one go. The account in use stays the same, unless there is none, or it is **still out (expired, disabled, refused) after the ticked rows are saved**. Then the first kept Active account becomes the one in use. An account in use that a ticked row has just updated or replaced isn't out any more, so it stays in use (US-08 AC1).
   **8.1. A TV that has no account yet keeps what it receives without asking** (AM-75; OD-22, J11). Everything else of §8 holds: the same rows, the same checks.
   - **Only on a TV with no saved account,** when the accounts arrive and again at the moment of keeping. With one or more, or after the browser deleted Salon's data (keeping then removes what is left of the old accounts), the list and **Keep** are as above. If an account was saved meanwhile, nothing is kept without asking: the list shows, matched again with what is saved (§9).
   - **Only when every account received answered Active,** the ones ticked by default. One that is expired, disabled or refused, isn't an Xtream server, got no answer or says a word Salon doesn't know needs a decision: nothing is kept, and the list waits for **Keep**.
   - **Only while nobody chose.** Ticking or unticking a row makes the list wait for **Keep**. So does Back, which asks its question; leaving before the end of the checks keeps nothing.
   - **The TV says what it did:** how many accounts were kept, their names (the first three, then how many others), and that Settings → Accounts removes them. An account that couldn't be written stays on the list with why, as after **Keep**.
   - **Then Home,** or where the person came from: the language step (US-63) is skipped and its defaults hold; it stays in Settings.
   - **Why this is acceptable.** The code is read on that TV's own screen, lives 10 minutes and is used once, and the person has just chosen the accounts on the phone: asking again on the TV is the same question twice. Someone who guesses the code can only add their own accounts to an empty TV. That shows them nothing of the household, replaces nothing, and is undone in Settings → Accounts.
   - **What doesn't change:** the encryption (§4), the code, its life and its single use (§1, §6), the limits (§6), memory only until the accounts are kept, and nothing logged but counts and error codes.
9. **The match rule: the same server and the same user name is the same account.** "Same server" is the same `SourceKey` (scheme, host and port), and the user name is compared exactly, after trimming. The secrets stay in memory during the comparison, and nothing says which user name matched. **A saved account whose login is lost matches nothing** (`AND-03b`): there is no user name to compare, and the login may only be unreadable for now. It is §10's offer. On the phone, "save it here too" asks nothing, so there the account sent is a new one.
   - **A match updates** the saved account in place (`AccountService.replace`): the password and the status change; the id, the TV's nickname, the order, the library and the content-language choices stay. It never becomes a second copy. A match whose check fails changes nothing (US-08 AC4), even for "provider didn't answer".
   - **No match is a new account,** added after the others with the phone's nickname, also on a server the TV already knows. The two accounts then share the library of that server (LIB-05).
10. **What becomes of Replace.** The first design had one account in the envelope and offered **Replace** as the default when the TV had an account on the same server, which suited one daily trial. With several accounts it would guess wrong, and it would remove something without asking, so:
    - Replace is **no longer a default**. It is an offer on the row, unticked: when a **new** account **whose check answered Active** comes for a server where a saved account is **out** (expired, disabled, refused) or has under 6 h left (the band where Home's banner offers Replace, US-09 AC4), its row gains a second box, "Replace “Trial Monday” (expired) with this account". Ticked, the new login takes the old account's place (`AccountService.replace`: its nickname, order and library stay, no dead copy is left). Unticked, both are kept.
    - **So is a saved account whose login is lost** (`AND-03b`), whatever time it has left: "Replace “Papa” (login lost) with this account". Only the person knows whether it is the same one. Unticked, the received account goes beside it, and nothing of it is touched.
    - **A saved account that a received one matches (§9) is never offered,** whatever that row's result or tick. The match is its update; a second `replace` on the same account would lose one of the two logins.
    - **One saved account is offered on one row at most, and one row has one offer at most:** the first new account of that server, in the phone's order, whose check answered Active and that has no offer yet. Several such saved accounts are taken in Accounts' order. An expired, disabled or refused account can't be kept, so it gets no offer. Neither does one that didn't answer, even ticked by hand: `AccountService.replace` needs a check that passed (US-08 AC4). An offer that is shown stays on its row, also after **Check again**.
    - An account with more time left, whose login is here, is never offered.
    - The account menu's "Receive replacement from phone" is dropped: **Receive from my phone** covers it. "Replace details…" (US-08, typed) doesn't change.
11. **Where the TV offers it:** first on Welcome, in the TV form, next to **Add account** in Accounts, and on Home's expiry banner (UX §4.3.1). **Only when the companion says so:** `capabilities.features.handoff` is `true`. With no companion (a 404, a 502 or no answer) nothing about the handoff appears, on the TV or the phone, and every screen is as it is without it. That is production until its first promote, and any outage. One exception: the page behind the address `#/send`, opened by hand or from an old QR code, says that sending needs the home server (UX §4.3).
    *(AM-83)* **In the Android app a phone and a tablet receive too,** at the same places but the banner. The app has a storage of its own, so the accounts in the browser of the same phone aren't there; the protocol, its limits and what is stored are the same. The app is hidden while the code is typed in the browser: the receiver asks at once when it is shown again, and opens a new code by itself when the one on the screen has expired meanwhile, and says that nothing arrived with the last one. A check (§8) that got no answer while the app was hidden is made again, once, when it is shown: Android may have cut it. This holds on a TV in the app too. On the web a phone and a laptop only send. §8.1 stays a TV's: a phone waits for Keep.

## Why no end-to-end encryption (US-05 AC8)
- **Cost:** about 1 day including tests, plus an 8 KB lazy chunk with a pure-JS X25519 implementation (`crypto.subtle` is unavailable).
- **Benefit is low here:**
  1. The same server receives the **same credentials in plain form** to build the search index (ADR-0011).
  2. The server **serves the app's JavaScript**, so a compromised server could simply ship code that skips encryption.
  3. The credentials already cross the internet in plain HTTP on every provider request.

  End-to-end encryption would mainly protect against **accidental** server logging, and that's addressed directly: no body logging, route templates in logs, QA checks of logs and disk (US-05 AC6).
- **Revisit** if credentials ever stop transiting the server for other features, or if HTTPS mode (ADR-0018) arrives.

## Consequences
- **Positive:** no typing on the TV, for one account or for all of them; one shape and one screen for both; a simple, auditable protocol; plain short requests that every TV browser and proxy handles; delivery in about 2 s; nothing persisted.
- **Negative:**
  - Credentials sit in server memory for ≤ 10 min, and cross the home LAN in plain HTTP between the server and a TV. This is accepted for the household; the tailnet encrypts the phone's leg when it's away.
  - The TV sends one small request every 2 s while the handoff screen is open (at most 300 in 10 minutes). Negligible.
  - One code now carries every account the person ticked. The exposure is the same in kind (memory only, 10 min, read once) and larger in amount.
  - Someone at home who guesses a live code can fill the TV's list with accounts, and nothing else: the person sees each row before Keep, and an update whose check fails changes nothing. On a TV that has no account yet, those accounts are kept if they all work, and the TV says so (§8.1).
  - US-05 AC8 is deferred (PRD refinement A3, accepted by the owner).
- **The contract is made** (`CORE-01c`, 2026-12-22): `HandoffEnvelope` in `core/ports/companion.ts` and `HandoffEnvelopeSchema` in `core/schemas/companion.ts` are version 2, and the phone, the TV and the companion all use them. It was planned before `CMP-02` and `CORE-17` and came after: each carried its own copy of the shape below until then, word for word the same, so nothing changed on the wire.
  ```ts
  /** One account in a handoff (ADR-0012 §3). */
  export interface HandoffAccount {
    readonly sourceType: SourceType;
    readonly nickname?: string;
    readonly config: unknown;
    readonly secrets: SourceSecrets;
  }
  export interface HandoffEnvelope {
    readonly v: 2;
    readonly enc: 'none';
    /** 1 to 40 (HANDOFF_MAX_ACCOUNTS), in the phone's order. */
    readonly accounts: readonly HandoffAccount[];
  }
  ```
  and in the schema `v: v.literal(2)`, `accounts: v.pipe(v.array(…), v.minLength(1), v.maxLength(HANDOFF_MAX_ACCOUNTS))`. `HttpRequest.method` (`core/ports/http.ts`) gains `'PUT'`, which the phone's request needs (§1). `CompanionClient.handoff`'s methods, the error codes and the capabilities didn't change.
- **Not a contract:** `AccountService.save` makes each saved account the active one, so keeping several needs a batch in L3 (`CORE-17`): save and replace without activating, then activate at most one.
- **Follow-up:** the QR code generator is a lazy chunk. Rate-limit and TTL behaviour is covered by QA tests (US-05 AC4, AC5).

## Alternatives considered
- **A TV-generated key plus E2E now:** deferred, for the reasons above.
- **Long-polling (25 s):** rejected for now (CTO M-4). It needs proxy settings and two extra Gate 0 checks to meet a target that 2-second polling already meets.
- **WebSockets or Server-Sent Events:** not needed for a one-off transfer. SSE is kept for sync presence (Later).
- **Reading the clipboard or using a local network discovery protocol:** reading the clipboard isn't possible over HTTP, and discovery protocols aren't available to web pages.
- **Storing accounts on the server and syncing them** (`SYNC-02`): Later, and only with the vault (Q5).
- **One account per code, sent one after the other** (OD-16): rejected. The TV would poll again after each one, and the person would press through one screen per account.
- **Reading both v1 and v2:** rejected. No v1 sender exists, so the code would never run.
- **Keeping everything without asking:** rejected. It is one press less, but a wrong or dead account would be saved, and the owner asked for the choice. §8.1 does it for a TV that has no account yet, and only when every account works.
- **Matching by server only,** as the first design did: rejected. Two accounts on one server are common (two trials, or one per screen), and one would overwrite the other.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted; first item of v0.2. Long-poll replaced by 2-second polling (GET answers 204 or 200 at once); `flush_interval -1`, GA-8 and GI-6 dropped. QR codes use the same channel's tailnet origin. A3 accepted. | CTO M-4; OD-02 D-11; OD-03 |
| 2026-12-21 | Several accounts in one handoff: the envelope is v2 with 1 to 20 accounts (§3; v1 was never sent), the body limit goes from 8 to 32 KB, 16 open codes at most (§6), the phone's list with checkboxes and "All" (§7), the TV's check and choice screen (§8), the match by server and user name (§9), Replace becomes an unticked offer for an account that is out or nearly (§10), the entry points and the capabilities flag (§11). Protocol, rate limit, life of a code, read-once and memory-only unchanged. A contract PR changes `HandoffEnvelope` before `CMP-02`. `DOC-0012b` | OD-16 item 2 |
| 2026-12-22 | §11: a 502 counts as no companion too (production until its first promote), and the page behind `#/send` says that sending needs the home server instead of not appearing, as `US-05b` built it. No decision is reversed. | #51, #61 |
| 2026-12-24 | §3, §6: 1 to 40 accounts in one handoff instead of 20, and a body of 64 KB instead of 32: the owner's household has 22 saved accounts. The codes, their life, read-once and memory-only are unchanged; 16 open codes hold 1 MB at most. | The owner's test of 2026-12-24; `CHORE-SEND-19`; AM-46 |
| 2026-12-22 | The contract is made (Consequences): `HandoffEnvelope` and `HandoffEnvelopeSchema` in core are version 2, the two temporary copies are gone, and `HttpRequest.method` takes `PUT`. The wire doesn't change. No decision is reversed. | `CORE-01c`; #46, #49 |
| 2026-12-26 | §8.1: a TV that has no account yet keeps the accounts it receives without asking, when every one of them answered Active and nobody changed a tick; checked again at the moment of keeping. A TV that has an account asks as before. Encryption, code, expiry, limits and logs unchanged. | OD-22 (J11); `UI-19`; AM-75 |
| 2027-01-01 | §9, §10: a saved account whose login is lost, or can't be read, matches no received account; it is offered for replacement, unticked, with its name. No decision is reversed. | `AND-03b`, the review of #273 |
| 2027-01-02 | §11: in the Android app a phone and a tablet receive too, as a TV does; they ask at once when the app is shown again, and make again the checks that were cut. Protocol, code, expiry, limits and logs unchanged; on the web nothing changes. | `AND-03e`; AM-83 |
