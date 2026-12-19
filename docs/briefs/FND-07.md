# FND-07: Web build (Vite 8, `/r/<buildId>/`, `version.json`, Staging badge)

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; M (07 §4.1 row 7) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (root config, build) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #8, merged 2026-12-08) |

## 1. Goal
`pnpm build` turns `apps/web` into a release folder that `salon-activate` can switch to on either channel: hashed assets under `/r/<buildId>/`, `index.html` and `version.json` at the root, targets taken from `.browserslistrc`. A tiny Preact placeholder app proves the chain (CSP, classic worker, Staging badge) until FE-1 brings the real shell.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-07:** "Web build: Vite 8 targets from `.browserslistrc`, classic data worker, `/r/<buildId>/`, `buildId` = `YYYYMMDD-HHMM-<sha>` (UTC), `version.json` with `mode`. A **"Staging" badge** appears at run time whenever the page's origin is on port 8080, so a promoted build is byte-identical."
- **04 B4:** "`base: '/r/<buildId>/'`, with `buildId` = `YYYYMMDD-HHMM-<git short sha>` (UTC build time) … `build.manifest: true`. A small in-repo plugin writes `version.json` (`version`, `buildId`, `builtAt`, `mode: 'production' | 'test'`, …). `index.html` is the only file served from the root."
- **04 G8:** "Vite 8 … Succeeds with no warnings (top-level await = error)."
- **ADR-0009 §4 / 03 §7.3:** no inline scripts, no `style="…"` attributes, no `eval`; `worker-src 'self'` (no `blob:` workers).
- **Check:** `pnpm build` produces `dist/web` with the layout in §3; `pnpm build:check` passes (FND-08).
- **M0 exit 2 (part):** "A page on `:8080` shows the Staging badge; the same build on production doesn't." (on the server: INF-2)

## 3. Contracts and types
- **Layout** (`dist/web` = one release folder; Caddy maps `/r/<buildId>/X` to `releases/<buildId>/X`):
  `index.html`, `version.json`, `assets/index-<hash>.js` (+ `.gz`), `assets/index-<hash>.css`, `assets/data-worker-<hash>.js` (classic IIFE), `.vite/manifest.json` (read by `check-budgets`).
- **`version.json`** (proposed in this PR; `apiVersion` and data versions arrive with the items that own them):
  `{"version":"0.0.0","buildId":"20261208-1930-0123abc","builtAt":"2026-12-08T19:30:12.345Z","mode":"production"}`
  `mode` is `"test"` for `pnpm build:test` (`vite build --mode test`); any other Vite mode fails the build.
- `BUILD_ID_PATTERN = /^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$/`, the same as `salon-activate`'s `ID_RE` (a test compares them).
- `isStagingOrigin(location: Pick<Location, 'port'>): boolean` (`apps/web/src/staging.ts`): `port === '8080'`.

## 4. Doc sections that apply
- 04 §1.5 and B1–B6 (build), §1.6 (engine floor), §7.6 G8; ADR-0009 §3–§4 (channels, `mode`); ADR-0015; 03 §7.3 (CSP); 06 §3.4 (Caddy paths, which files production hides under `/r/`).

## 5. Files and lane
- **New:** `apps/web/vite.config.ts`, `apps/web/index.html`, `apps/web/src/{main.ts,data-worker.ts,staging.ts,placeholder-app.tsx,placeholder.css}` (+ test); `tools/{targets,build-id,version-json,strict-build}.ts` (+ tests).
- Placeholders written by OPS for this item only: `main.ts` and `index.html` belong to FE-1 (L5), `data-worker.ts` to BE-1 (L2); they replace them.
- Root scripts `build`, `build:test`; `apps/web` and `tools` package scripts and catalog dependencies; `tools/tsconfig.json` also checks `apps/web/vite.config.ts`.
- `stylelint.config.js`: `declaration-block-no-redundant-longhand-properties` no longer asks for the banned logical shorthands (an FND-04 fix found by the first stylesheet).

## 6. Dependencies
FND-03 to FND-06 (merged). Catalog versions only: vite 8.3.8, @preact/preset-vite 2.10.6, @babel/core 7.29.13, preact 10.29.8, browserslist 4.29.6. No new dependency.

## 7. Test plan
- **Unit (tools project):** targets from `.browserslistrc` (oldest per engine, errors on unknown engines), build ID format, `version.json` written by a real small Vite build in a temp folder (`mode` test; a `development` mode refused), the no-warnings plugin (a clean build passes, top-level await fails).
- **Component (focus-ui):** the placeholder renders "Salon"; the badge only when `isStagingOrigin`.
- **One-off, not committed:** headless Chromium on `http://salon.test:8080/` and `http://salon.test/`, served like the Caddyfile with the app CSP: badge on `:8080` only, worker answers `ready`, 0 CSP violations, 0 console errors.
- **Device checks:** none for the placeholder; G0b runs the real build on both TVs.

## 8. Budgets
Placeholder: first JavaScript 5.1 KB, CSS 0.4 KB, first load 6.2 KB (gzip, `check-budgets`). Build time about 1 s.

## 9. Privacy and safety notes
No host, credential or content in the app. Source maps are off (nothing to leak). `assetsInlineLimit: 0` keeps every image a file that SEC-08 can check. Non-negotiables at risk: 8 (engine floor), 10 (gzip only), 11 (CSP).

## 10. Out of scope
The real shell, i18n, the update check (`UpdateService`), icons and the web manifest; `apiVersion` and data versions in `version.json`; refusing a dirty tree (`REL-05`); deploy (`INF-2`); CI (`FND-09`).

## 11. Open points
1. **Layout (TL):** 06 §3.4 draws `releases/<buildId>/` as "index.html, version.json, icons, assets"; this build keeps it flat (`assets/` next to `index.html`), which matches the Caddy mapping. Confirm.
2. **`.vite/manifest.json`** sits in the release folder and would be served under `/r/` on staging and production (harmless, no secrets). `INF-2` may leave it out of the upload.
3. **Source maps** are off; 04's illustration has `'hidden'`. Turn them on when someone needs them (TL).
4. **Staging badge design (UX, 07 §14 item 5):** the placeholder badge is plain text in a border.
5. **UNVERIFIED:** the build on Chromium 79 and the TVs (G0b, the nightly self-test).
