# FND-05: The four local safety lint rules

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; M (07 §4.1 row 5) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (security rules, one new dev dependency) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #6, merged 2026-12-08) |

## 1. Goal
Four small ESLint rules, in `tools/eslint-rules/` (04 §1.7), that turn non-negotiables 5, 6 and 12 and US-61 AC1 into lint errors before any feature code exists.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-05:** "The **four** local safety lint rules, each with tests: `salon/no-secure-context-api`, `salon/no-list-all-items-on-device`, `salon/no-raw-stream-url-log`, `salon/no-jsx-literal-text`"
- **04 §1.7 table:** `no-secure-context-api` enforces ADR-0013; `no-list-all-items-on-device`: "`listAllItems` is called only under `server/` (ADR-0004 §5)"; `no-raw-stream-url-log`: "Bans passing `PlaybackSource.url` to the logger or to storage"; `no-jsx-literal-text`: "No hard-coded UI text in JSX or in `aria-label`/`title` props. Strings come from the catalogue (US-61 AC1)."
- **04 §1.6:** the secure-context list: "`crypto.subtle`, `crypto.randomUUID`, `navigator.clipboard`, `navigator.serviceWorker`, `caches`, `navigator.storage.persist/estimate`, `navigator.wakeLock`".
- **Check:** each rule has passing and failing RuleTester cases, run by Vitest in the `tools` project.

## 3. Contracts and types
Consumed, not changed: `PlaybackSource` and `Logger` (03 §3.4.2, §3.4.7), `SourceProvider.listAllItems` (ADR-0004 §5). The URL rule finds them **by type name** (`PlaybackSource`; receivers typed `Logger`/`Console`; storage typed `Db`, `DbTx`, `Storage`, `IDBObjectStore`, `SecretStore`), so `CORE-01` must keep those names, or update the rule.

## 4. Doc sections that apply
- 04 §1.6, §1.7; ADR-0013 §1–§2; ADR-0004 §5; 03 §4.5 ("Never stored"), §6.6; PRD US-61 AC1, AC4.

## 5. Files and lane
- **New:** `tools/eslint-rules/{index,create-rule,test-support}.ts`, one file and one `*.test.ts` per rule, `fixtures/` (a tiny tsconfig project for the typed tests).
- **Wiring:** `eslint.config.js` (FND-04).

## 6. Dependencies
FND-04. New dev dependency `@typescript-eslint/utils` 8.74.0 (same release as `typescript-eslint`, already in the lockfile through it): typed rule helpers, the JSX node types and the parser services. Recorded in `toolchain-lock.md`.

## 7. Test plan
Semantics, each proven by RuleTester cases:
- **`no-secure-context-api`** (device code): reads of the listed APIs, also through `window.`/`self.`/`globalThis.`, optional chaining, `['x']`, destructuring, bare `caches`/`ClipboardItem` and `typeof caches`. Allowed: `crypto.getRandomValues`, `'serviceWorker' in navigator`, local bindings with the same names (`import { webcrypto as crypto }`), type positions.
- **`no-list-all-items-on-device`** (all files): any read of a `listAllItems` member, destructuring included, outside the top-level `server/`. Declaring or implementing it is allowed everywhere. A guard test that must call it uses a disable comment with the reason.
- **`no-raw-stream-url-log`** (all TS): a `PlaybackSource.url`, a variable holding it (`const u = src.url`, `{ url } = src`, a destructured parameter) or a whole `PlaybackSource` (also in arrays, spreads, templates, `String()`), passed to a logger method, a storage write (`put`, `add`, `set`, `setItem`), `history.pushState/replaceState`, or assigned to `document.cookie`/`location.hash`. Without type information it falls back to names (`src`, `source`, `*Source`; `log`, `logger`, `*Logger`; `db`, `tx`, `localStorage`). Allowed: other fields, other `url`s, handing the URL to the engine.
- **`no-jsx-literal-text`** (`*.tsx`, not tests): JSX text with a letter (any script), string or template literals as children (also in `?:` and `||`), literal values of `aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, `alt`, `label`, `placeholder`, `title` (option `attributes`). Allowed: text without letters (`·`, `/`, digits), expressions.
- Wiring proven by a temporary file in a device package (not committed): every rule reports.

## 8. Budgets
None.

## 9. Privacy and safety notes
The rules protect non-negotiables 5, 6 and 12. Test code uses placeholder names only; no URL with credentials appears in a fixture.

## 10. Out of scope
Runtime guards (the `role === 'device'` throw is `CORE-04c`); the redactor itself (`CORE-*`); a docs site for the rules.

## 11. Open points
1. **Attributes beyond `aria-label`/`title` (PO, TL):** the JSX rule also checks `alt`, `placeholder`, `label` and the other text-bearing ARIA props, because US-61 AC1 says no interface text in code at all.
2. **Size:** 04 §1.7 expected 20–60 lines per rule; the URL rule is about 190 with its comments, because type-based detection needs the variable and destructuring cases to be useful.
