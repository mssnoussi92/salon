# CORE-04a: Xtream source factory (URL clean-up, smart paste, `sourceKey`, config/secrets split)

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 6) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2, who writes `AccountService` in L3); the TL for the open points |
| Design PR first? | no: `SourceFactory` and `PasteResult` are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08; review: TL, PO (labels) |
| Status | Done (PR #31, merged 2026-12-08) |

## 1. Goal
The pure, network-free half of the Xtream source: turn what a person types or pastes into a clean server address, a credential-free `sourceKey`, and two separate halves, the `{ baseUrl }` config for the account record and the `{ username, password }` secrets for the `SecretStore`. `US-02` and `US-03` (FE-2) and `AccountService` (L3) build on it; `CORE-04b` adds `create()` and the provider.

## 2. Acceptance criteria (copied)
- **07 §4.2 row 6:** "Xtream factory: URL clean-up, the smart-paste parser (US-03), a credential-free `sourceKey`, the config/secrets split" (ONB-02, ONB-03).
- **US-02 AC1:** "Given I type ` provider.example:8080/ ` (with spaces), when I submit, then the server becomes `http://provider.example:8080`: spaces trimmed, `http://` added, trailing slash removed, port kept."
- **US-02 AC2:** "Given I enter a URL ending in `/player_api.php?...` or `/get.php?...`, then the path and query are removed from the server field, and the username and password are filled in from it (`ONB-03`)."
- **US-02 AC3:** "Given I enter `https://…`, then it's kept as entered."
- **US-02 AC4** (the factory's part): "Given a field is empty, then Submit is disabled and the missing field is named." → one `FieldError` per field (`baseUrl`, `username`, `password`).
- **US-03 AC1:** "(a) `http://provider.example:8080/get.php?username=USER&password=PASS&type=m3u_plus&output=ts` (b) `…/player_api.php?username=USER&password=PASS` (c) a stream URL such as `…/live/USER/PASS/1234.ts`, or the same with `/movie/` or `/series/`" fill server, username and password.
- **US-03 AC2:** "labelled lines … matched without regard to case: server: `url`, `host`, `server`, `serveur`, `portal`; username: `username`, `user`, `login`, `utilisateur`; password: `password`, `pass`, `mot de passe`. If a field is missing, it gets the focus. No other text is guessed."
- **US-03 AC4:** "Given text that isn't recognised, then nothing already typed is overwritten" → `parsePaste` returns `null`.
- **03 §7.5:** "`normaliseServerUrl` accepts `http` and `https` only, and strips paths, query strings and embedded credentials into the form fields."
- **03 §5.1:** `SourceKey` = "`type:` + scheme + lowercase host + explicit port. No path, no credentials."
- **Orchestrator's checks:** messages in English, French or Arabic wording; never guess when two values disagree; an `https` address is kept and flagged; table-driven tests with placeholders only.
- **Never guess, in checks:** a field two parts of the text give differently is left out (a parameter given twice, `username=USER&username=OTHER`, counts as two parts); two servers named at the same level give no server; a value of more than one word is left out; a credential that sentence punctuation could change (`password=PASS!` at the end of a sentence) is left out; a line that is an address (`user.example:8080`) is never read as a label.

## 3. Contracts and types
- **Frozen, consumed as is:** `SourceFactory<Config>`, `PasteResult<Config>` (`core/ports/source.ts`); `SourceSecrets`, `FieldError`, `FieldErrorCode`, `Result`, `SourceOrigin`, `sourceKeyOf` (`core/domain`). No contract change.
- **New in `core/sources/xtream` (L2, not a contract):** `XtreamConfig { baseUrl }`; `normaliseServerUrl(input) → Result<CleanServerUrl, FieldErrorCode>` with `changes` (for the 05 §4.2 hint), the credentials found in the address, and `https`; `parseXtreamConfig`, `splitXtreamAccount(form) → { config, secrets }`, `xtreamSourceKey`, `parseXtreamPaste`; `xtreamFactory` = the frozen factory without `create` (CORE-04b adds it with the provider).
- Example: ` HTTP://Provider.Example:8080/get.php?username=USER&password=PASS ` → config `{ baseUrl: 'http://provider.example:8080' }`, secrets `{ username: 'USER', password: 'PASS' }`, key `xtream:http://provider.example:8080`.

## 4. Doc sections that apply
03 §3.4.1–§3.4.2 (factory, `normaliseServerUrl`), §4.2 (login flow), §5.1–§5.2 (keys, `{ baseUrl }`), §5.6, §7.5; ADR-0004 §1; ADR-0013, ADR-0018 (HTTP baseline); PRD US-02, US-03; 05 §4.2 (visible clean-up, smart paste box).

## 5. Files and lane
- **May write:** `packages/core/src/sources/**`, `packages/test-fixtures/src/xtream/factory.test.ts` (L2 since OD-08), this brief.
- **Outside the lane, needed:** one `exports` line in `packages/core/package.json`: `"./sources/xtream": "./src/sources/xtream/index.ts"`, the subpath 04 §7.2 and §1.4 name (`@salon/core/sources/xtream`). No `core/sources` barrel.
- **Must not touch:** frozen contracts, `core/app` (`AccountService`, L3), `ui/features` (US-02, US-03), docs/07.

## 6. Dependencies
CORE-01 (Done), QA-01b (Done). The core tests use its placeholders `provider.example:8080`, `USER`, `PASS` as literals (`@salon/core` can't depend on `@salon/test-fixtures`, which depends on it); one test in `@salon/test-fixtures` checks the factory against the fixture panel's own links.

## 7. Test plan
- **Unit (Node, `core` project), table-driven:** clean-up (scheme missing or uppercase, slashes, paths, query, `#`, default ports, whitespace and bidi marks, user info, IPv4 and IPv6, https, every invalid form, idempotence); credentials from query, user info and stream paths, and a disagreement dropping the field (also a parameter given twice, and a Markdown link `[URL](URL)`); `parseConfig` and the split (every field named, lengths, nothing secret in the config or the key); smart paste (US-03 AC1 a–c, EN/FR/AR messages, decorations, label on its own line, `Port:` lines, conflicting values, sentence punctuation, unrecognised text → `null`).
- **Fixtures (`tools` project):** `fixtureApiUrl()`, a `get.php` link and stream URLs on `FIXTURE_ORIGIN` paste back to that origin, the fixture account and `xtream:http://provider.example:8080`, so CORE-04b's provider reaches `FixtureTransport`.
- Coverage ≥ the `core/sources` floor (90 % lines, 85 % branches).
- **E2E, device checks:** none (US-02 and US-03 own the form).

## 8. Budgets
A few KB of the first-load JS (the form needs it on the main thread). Paste text above 16 KB is not parsed.

## 9. Privacy and safety notes
Rules 2 and 12: the config and the key are built from scheme, host and port only, so no credential can reach the account record, a library key or a log; nothing here logs. Tests use placeholders only. No secure-context API, no network.

## 10. Out of scope
`create()`, `checkAccount`, lists (CORE-04b); details, now/next, `resolvePlayback` (CORE-04c); the byte guard (CORE-04d); the form and paste box (US-02, US-03); `AccountService.parsePaste` over every factory (L3); M3U detection (Later, 03 §8.1).

## 11. Open points
1. **Labels beyond US-03 AC2** (PO): French `portail`, `lien`, `identifiant`, `nom d'utilisateur`, `mdp`; English `link`, `dns`, `m3u`, `pwd`, `passwd`; Arabic `سيرفر`, `خادم`, `هوست`, `بورتال`, `رابط`, `مستخدم`, `يوزر`, `يوزرنيم`, `مرور`, `سر`, `سري`, `باسورد`; `port` / `منفذ` / `بورت` lines.
2. **03 §3.4.1 lists `normaliseServerUrl` among the pure rules of `core/domain`** (L3). It lives in `core/sources/xtream` here, because it strips Xtream paths and is L2's item; `AccountService` reaches it through the factory (TL).
3. `XtreamConfig` is not in `ports/source.ts`; 03 §5.2 gives it as `{ baseUrl }`, defined here.
4. UNVERIFIED: that any provider answers on `https` (ADR-0013: HTTP only); passwords with leading or trailing spaces (trimmed here).
5. **Stream URLs without `/live/`** (`…/USER/PASS/1234`, PO): US-03 AC1 (c) names `/live/`, `/movie/`, `/series/` only, so the shorter form gives the server and no credentials. Accepting it is one line if the PO wants it.
6. **The SourceFactory shape** (TL): `xtreamFactory` is `Omit<SourceFactory<XtreamConfig>, 'create'>` until CORE-04b adds `create()`; no contract change.
