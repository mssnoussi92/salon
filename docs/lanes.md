# Lane map: who writes which path

| | |
|---|---|
| **Owner** | Delivery lead (DL); written for `FND-10b` (2026-12-08) |
| **Rules live in** | [`07-delivery-plan.md`](07-delivery-plan.md) §7.1 (lanes: owner, contributors, when active) and §7.2 (hotspots); the short form is in [`AGENTS.md`](../AGENTS.md) "Lanes". If this page and 07 disagree, 07 wins: fix this page. |
| **What this page adds** | The same lanes seen from the repository tree: for a path, which lane writes it and who reviews a change to it. |
| **Changed by OD-08** (2026-12-08) | Lane L9 has no agent: the owner tests the real app. Its paths moved to L1, L2, L5 and the orchestrator; the tools that used the QA accounts are not run or built any more ([`decisions-log.md`](decisions-log.md) OD-08). |
| **Updated** (2026-12-09, `CHORE-M1a`) | L2's rows name `apps/web/src/data-worker*` (#48) and the `http/` and `clock/` folders of `platform-web` (#47); `build-icons` and `i18n-pseudo` left the later `tools/` gates (#46). (2026-12-25, `AND-01`) The Android app's contract, its rows and its fake |

## How to use it
1. Find the **most specific** row that matches the path you want to change.
2. If it is your lane, change it in your item's PR.
3. If it isn't, don't edit it in your branch: open a PR to that lane's owner, or ask the orchestrator to announce the cross-lane change (07 §7.2, Definition of Ready 7). The orchestrator may authorise a small edit outside your lane; say so in the PR.
4. Every PR is reviewed by **a different agent**. The TL also reviews contract, security, infrastructure and dependency changes (07 §1.2 step 4).

All agents act through the owner's single GitHub login (07 DL-15), so GitHub cannot route reviews per lane: there is no `CODEOWNERS` file, and this page is the lookup.

## Paths
Planned paths (04 §7.1) are listed with the item that creates them.

### Repository root, CI and documents
| Path | Writes | Contributes by PR or approves | Notes |
|---|---|---|---|
| `package.json`, `pnpm-workspace.yaml` (catalog), `pnpm-lock.yaml` | L1 OPS | TL (dependencies) | One dependency PR at a time, 14-day rule ([`toolchain-lock.md`](toolchain-lock.md)) |
| `tsconfig*.json`, `eslint.config.js`, `prettier.config.js`, `stylelint.config.js`, `vitest.config.ts`, `knip.json`, `.dependency-cruiser.cjs`, `.browserslistrc`, `.escheckrc`, `.gitignore`, `.prettierignore` | L1 OPS | TL | Root configuration |
| `.github/workflows/`, `.github/actions/` | L1 OPS | | CI (`FND-09`); `android.yml` arrives with `AND-02` (ADR-0021) |
| `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/` | L1 OPS | DL (`FND-10b`; QA's part since OD-08) | The working agreement |
| `infra/`, `scripts/` | L1 OPS | | Runbook scripts run only through `infra-push.sh`, by the orchestrator, in an approved window |
| `AGENTS.md`, `docs/lanes.md`, `docs/briefs/README.md` | DL | | `FND-10a`, `FND-10b` |
| `docs/briefs/<ID>.md` | TL (technical) or PO (story) | The other one reviews it | The implementing agent updates the status line and keeps scope changes in step |
| `docs/00`–`08`, `docs/adr/`, `docs/decisions-log.md` | Each document's owner ([`README.md`](README.md)) | | The decisions log records the owner's decisions only |
| `docs/toolchain-lock.md` | L1 OPS | **TL signs off** | |
| `docs/qa/`, `docs/09-gate0-results.md` | DL (the orchestrator) | | Device checklists for the owner's tests; Gate 0 results, closed as they stand (OD-08) |

### Tools
| Path | Writes | Contributes by PR or approves | Notes |
|---|---|---|---|
| `tools/*.ts` gates (`sec08-scan`, `check-budgets`, `check-web-build`, `check-category-tagger`, `precompress`, `check-pr-title`, `targets`, `build-id`, `version-json`, `strict-build`, `retry-styles`; later `check-licences`) | L1 OPS | | Coverage floor 80 % lines, 70 % branches (04 §6.7). No `build-icons` (the icons are self-drawn, `UI-02a`) and no `i18n-pseudo` (the pseudo-locale is `packages/ui/src/i18n/pseudo.ts`, `UI-03`) |
| `tools/eslint-rules/`, `tools/git-hooks/` | L1 OPS | | The four `salon/*` rules; the pre-push hook |
| `tools/playwright-chromium.sh` | L1 OPS | | Puts the tests' browser on CI's runner (`CHORE-CI-17`) |
| `tools/smoke-*` | L1 OPS | | GT-1 and GT-4, nightly (`GZ-04`); the Chromium 79 self-test (`QA-05`) |
| `tools/make-test-media` | L2 BE-1 | | Synthetic media for the mock provider (04 §6.4) |
| `tools/{record-fixtures,anonymise-fixtures,gate0-probe,provider-probe}` | Nobody: not run or built (OD-08) | | No agent or tool reads the QA account file any more. `provider-probe/` and `gate0-probe/` stay in the repository, unused; `record-fixtures` and `anonymise-fixtures` are not written. A change needs the orchestrator |

### Packages
| Path | Writes | Contributes by PR or approves | Notes |
|---|---|---|---|
| `packages/core/src/ports/`, `packages/core/src/domain/ids`, the Data API types (`packages/core/src/data/api.ts`), `packages/core/src/app/catalogue.ts` (`CatalogueService`), the error codes | **TL, contract PR only** | One agent per consuming lane | A port change also needs an ADR (07 §7.2 rule 1) |
| `packages/core/src/ports/native.ts`, `packages/core/src/schemas/native.ts`, `packages/test-fixtures/salon-native/messages.json` | **TL, contract PR only** | PLT (both sides of the bridge), BE-1 (`AND-03`) | What the Android app and its page say to each other (ADR-0021 §5, `AND-01`). The Kotlin tests read `messages.json` too |
| `packages/core/src/{sources,data,rpc,worker}/` | L2 BE-1 | | |
| `packages/core/src/{domain (except ids),search,schemas}/`, `packages/core/src/app/` (except `playback/`) | L3 BE-2 | L4 (`schemas/`, v0.2) | Content-language rules: data with a `dataVersion`, the PO decides their content |
| `packages/core/src/app/playback/`, `packages/core/src/capabilities/` | L7 PLT | WOS (LG rows, key maps) | Capability and key-map data change with device evidence and a `dataVersion` bump. The Android app's rows are apart, in `android-app.ts` |
| `packages/focus/` | L5 FE-1 | WOS (pointer mode) | |
| `packages/ui/src/{shell,components,virtual,styles,icons}/`, `packages/ui/src/i18n/` (the aggregator) | L5 FE-1 | UX approves `styles/tokens.css` | |
| `packages/ui/src/features/<id>/` (with `messages.en.ts`, `messages.fr.ts`) | L6 FE-2, FE-3 | BE-2 (error-code words) | Error codes (BE-2) and their words (FE) change together in one PR |
| `packages/platform-web/src/db/` | L2 BE-1 | | |
| `packages/platform-web/src/http/` (the fetch `HttpTransport`), `packages/platform-web/src/clock/` (the web `Clock`) | L2 BE-1 | PLT reviews | `CORE-04d` (#47). Given to BE-1 at the `CORE-01` freeze, the way `CORE-07a` writes `db/`. The two export lines in `packages/platform-web/src/index.ts` stay PLT's file |
| `packages/platform-web/` (everything else) | L7 PLT | | |
| `packages/test-fixtures/` (including `mock-provider/`) | L2 BE-1 | | Scanned by SEC-08; placeholders only. Hand-written fixtures (`QA-01b`), the mock provider (`QA-02`) |
| `packages/test-fixtures/salon-native/` (the fake Android app; `messages.json`: the contract row above) | L7 PLT (proposed) | BE-1, TL | `AND-01`. It keeps the rules of the contract: a rule changes there first |

### Apps, server, end-to-end tests
| Path | Writes | Contributes by PR or approves | Notes |
|---|---|---|---|
| `apps/web/src/main.ts`, `apps/web/index.html` | L5 FE-1 | L6 (the registration line) | Adding a feature is a one-line PR to FE-1 (07 §7.2 rule 3) |
| `apps/web/src/data-worker*` (the worker entry `data-worker.ts` and its tests, such as `data-worker.browser.test.ts`) | L2 BE-1 | | `CORE-07c` (#48). `main.ts`, which starts the worker, stays L5 |
| `apps/web/vite.config.ts`, `apps/web/package.json` | L1 OPS (proposed) | | The build (`FND-07`). Not named in 07 §7.1; DL to confirm |
| `apps/web/src/` (anything else) | L5 FE-1 (proposed) | | The composition root. Not named in 07 §7.1; today the OPS placeholder app (`FND-07`) |
| `apps/android/`, `packages/platform-android/`, `apps/web/src/{android,platform}/`, `apps/web/vite.android.config.ts` (`AND-02`, `AND-03`; ADR-0021) | L7 PLT | BE-1 (`AND-03`: HTTP, databases) | Unsigned in CI, signed on the laptop |
| `apps/webos/` (only under D-9) | L8 WOS | | |
| `server/companion/` (v0.2) | L4 BE-1, BE-2 | | One sub-folder per module |
| `e2e/` harness, `e2e/helpers/`, `playwright.config.ts` (`QA-03`) | L5 FE-1 | | Moved from L9 by OD-08 |
| `e2e/<area>/*.spec.ts` | L6, for its own stories | | Tagged `@p1` or `@tv` when they run per PR |

## Lanes at a glance
| Lane | Agent | Active |
|---|---|---|
| L1 Toolchain and infra | OPS | Step A, M0, then on request |
| L2 Core data | BE-1 | M1 → v0.2 |
| L3 Core domain and services | BE-2 | M1 → v0.2 |
| L4 Companion | BE-1, BE-2 | v0.2 |
| L5 Shell, focus, design system | FE-1 | M1 → M6 |
| L6 Features | FE-2, FE-3 | M1 → v0.2 |
| L7 Playback and platform | PLT | Step A (probe) → v0.2 |
| L8 LG | WOS (writes nothing alone: through L5 and L7) | Step A, M4 |
| L9 QA | **No agent** (OD-08): the owner tests the real app | — |
| Contracts | TL | Always |
