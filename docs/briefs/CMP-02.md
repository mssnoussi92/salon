# CMP-02: the handoff module

| | |
|---|---|
| Release / milestone | v0.2 V2.1, built in round 14 (OD-16) |
| Priority, size | M; M |
| Lane, author | L4 Companion; BE-1 |
| Reviewer | A different agent; the TL also reviews (security: credentials in memory; the contract still to come) |
| Design PR first? | no: ADR-0012, amended by `DOC-0012b`, fixes the protocol and the limits |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-21, from 07 §5 row 5, ADR-0012, 03 §4.7, §7.5 and US-05; review: TL |
| Status | In review (PR #46) |

## 1. Goal
The server's part of the phone-to-TV login: a TV opens a 6-digit code, a phone sends 1 to 20
accounts to it, and the TV takes them once. `capabilities.features.handoff` turns `true`, which the
screens to come (`US-05a`, `US-05b`) read. Nothing shows for the household yet: staging has no
companion before `INF-7`, and no screen uses the flag before those two.

## 2. Acceptance criteria (copied)
- **07 §5 row 5:** "Handoff module: code and poll token, **2-second polling** (no long-poll), read once, 10-min TTL, 5 wrong codes per minute per address, memory only, never logged; an envelope of 1 to 20 accounts, 32 KB at most, 16 open codes; `features.handoff` becomes `true`"
- **US-05 AC4:** "Given a code has been used once, or 10 min have passed, then the server has deleted the accounts. Using the code again says it doesn't work any more."
- **US-05 AC5:** "Given 5 wrong codes from the same address within a minute, then the server refuses further attempts from that address for 1 minute."
- **US-05 AC6:** "Given accounts in transit, then the server keeps them **in memory only**. They're never written to disk or to any log. QA checks the logs and the disk after a transfer."
- **03 §7.5:** "codes must be exactly 6 digits"; **03 §6.7:** `health` reports the "number of handoff slots".

## 3. Contracts and types
Frozen, consumed as is: `HandoffSession` (`core/ports/companion.ts`), `SourceSecretsSchema`, `SOURCE_TYPES`.

| Request | Answer |
|---|---|
| `POST /api/v1/handoff/sessions` (TV), body `{}` | 200 `{ code, pollToken, expiresAt }`; 503 `too-many-codes` while 16 are open |
| `PUT …/sessions/:code` (phone), the envelope | 204; 400 `invalid-body` with the fields; 413; 404 `unknown-code` (never given, ended or read); 410 `code-used` (sent to already, not read yet); 429 `rate-limited` |
| `GET …/sessions/:code` with `X-Poll-Token` (TV) | At once: 204 while empty; 200 with the envelope once, and the slot is gone; 404 `unknown-code` otherwise, also for a wrong token |

- **The envelope** (ADR-0012 §3): `{ v: 2, enc: 'none', accounts: [{ sourceType, nickname?, config, secrets }] }`, 1 to 20.
- **The contract isn't there yet.** `HandoffEnvelope` and `HandoffEnvelopeSchema` in core still have version 1 (`CORE-01c`, 07 §4.9 row 30, isn't merged). Until then the version 2 schema is `src/modules/handoff-envelope.ts`, word for word ADR-0012's. `CORE-01c` deletes that file and the companion's `valibot` line.
- New in `ModuleContext`: `counts: Map<string, () => number>`, what `health` counts (`{ handoffCodes }`).

## 4. Doc sections that apply
ADR-0012 §1–§6 (protocol, limits); 03 §4.7 (the flow), §6.7 (logs, `health`), §7.2 and §7.5 (threats, input); 05 §4.3.2 (what the phone says for each refusal).

## 5. Files and lane
- **May write:** `server/companion/**`: `src/modules/{handoff,handoff-envelope}.ts` and the test (new), `src/modules/{index,module,health}.ts`, `src/{app,errors,limits}.ts`, `package.json`, `README.md`, `dev/dev.test.ts`.
- **Listed edit (L1):** three lines of `pnpm-lock.yaml` (`valibot` 1.5.0, already in the catalog, as a dev dependency of the companion).
- **Must not touch:** `core/**`, `infra/**`, `apps/web`, docs/07, ADR text.

## 6. Dependencies
`CMP-01` (Done). `CORE-01c` isn't: see §3.

## 7. Test plan
- **`inject()` with fake timers:** read once; both ends of the ten minutes; the token; the fifth wrong code, the minute after it, each address alone, twenty at once; 16 codes; 32 KB to the byte; 0, 1, 3, 20 and 21 accounts; versions 1 and 3.
- **The log:** a whole transfer and every refusal, then no code, token, account or address in any line.
- **On sockets:** `pnpm companion:dev`'s two origins, one as the TV, the other as the phone.
- **On the server (with `INF-7`):** AC6's search of the journal and the disk after a transfer on staging (06, the v0.2 checks).

## 8. Budgets
At most 16 slots of 32 KB: 512 KB. Web budgets: not affected.

## 9. Privacy and safety notes
Rules 2, 12 and 14. The module imports no file or network API; the accounts are in one `Map`. A
schema refusal names fields, never values. A guessed code can only send: reading needs the token,
compared in constant time, and a wrong token gets the answer of an unknown code.

## 10. Out of scope
The device's client and checks (`CORE-17`), the screens (`US-05a`, `US-05b`), the QR code, end-to-end encryption (ADR-0012 §4), the server (`INF-7`).

## 11. Open points
- **Polls aren't counted as wrong codes.** The 404 of a `GET` is the same for a code that is open and one that isn't, so it helps no guess (TL).
- **No `DELETE`:** a TV that leaves the screen, or takes a new code, leaves the old one open for the rest of its ten minutes. One TV can use up the 16 by asking 16 times in ten minutes (TL).
- **An answer lost on the way to the TV loses the accounts:** read once is strict (ADR-0012), and the phone sends again with a new code.
