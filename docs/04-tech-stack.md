# 04 — Tech stack

| | |
|---|---|
| **Stage** | Tech stack (planning only, no code) |
| **Role** | Tech Lead |
| **Date** | 2026-12-07 |
| **Status** | v2, amended 2026-12-07 after the owner's decisions ([`decisions-log.md`](decisions-log.md) OD-01 to OD-05) and the CTO review ([`08-cto-review.md`](08-cto-review.md): C-2, C-3, C-5, C-6, C-9, M-2, M-4, M-5, M-8). On 2026-12-08 the Arabic-aware normaliser moved to `core/domain/text` (ADR-0019, AM-21). On 2026-12-20 the tech lead accepted B6's two CSS lines (`DOC-0020`). On 2026-12-21 §1.5 B1, §1.6 (CSS 3, CSS 4), §6.4 and gate G10 were brought in line with `BUG-CSS-IS-1` and `QA-02b` (`DOC-0012b`). When documents disagree, the precedence rule in [`adr/README.md`](adr/README.md) applies. |
| **Inputs** | [`00-context.md`](00-context.md), [`decisions-log.md`](decisions-log.md), [`02-prd.md`](02-prd.md), [`03-architecture.md`](03-architecture.md), [`adr/`](adr/README.md), [`05-ux-design.md`](05-ux-design.md), [`01-discovery/market-and-api-research.md`](01-discovery/market-and-api-research.md) |
| **Decisions** | [ADR-0014](adr/0014-ui-runtime-preact.md) UI runtime, [ADR-0015](adr/0015-toolchain-and-build-floor.md) toolchain and build floor, [ADR-0016](adr/0016-companion-server-stack.md) server stack, [ADR-0017](adr/0017-build-vs-buy-runtime-pieces.md) build vs buy; also [ADR-0018](adr/0018-https-mode-deferred.md) and [ADR-0019](adr/0019-content-languages.md) |
| **Versions** | **Policy:** the newest release that is at least 14 days old (ADR-0015 §1). **Exact pins:** [`toolchain-lock.md`](toolchain-lock.md), resolved from the registry on 2026-12-07 with a 2026-11-23 cut-off. This document names release lines only. |
| **Feeds** | Implementation plan, developers, QA, infrastructure |

**How to read this document**
- **Release names** follow the lean plan (OD-03): **Step A** (server setup + G0a device test), **v0.1** "Watch" (static web app; the server is Caddy only), **v0.2** (the companion service: whole-catalogue search, phone-to-TV handoff), **Later** (what the PRD called R2/R3).
- **Versions:** this document gives the release line (for example "Vite 8"). The exact version, release date and reason are in [`toolchain-lock.md`](toolchain-lock.md); nothing else pins versions.
- **"Measured"** sizes are `gzip -9` of the published distribution file, downloaded on 2026-12-07. "Bundlephobia" sizes are whole-package figures from bundlephobia.com, so they overstate anything that tree-shakes.
- **UNVERIFIED:** marks something nobody has tested yet. Section 9.2 lists the ones that need a Gate 0 check.
- Config snippets are **illustrations of a decision**, not files to copy.
- Placeholders only: `http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet>`.

---

## 0. Summary

**The stack in one paragraph.** Salon is a **TypeScript 6** monorepo managed by **pnpm 12 workspaces**, with **Node.js 26 LTS** on the laptop and in CI. The web client is built by **Vite 8**, which uses Rolldown and Oxc, with explicit `chrome79` and `ios16` targets. The UI runtime is **Preact 10** (about 6.3 KB measured for the core plus hooks); Preact 11 only if G0b proves it's needed. The pieces that are specific to a TV are written in house, because no library fits virtualised, index-based grids on Chromium 79: the focus engine, the virtualiser, the router, the worker RPC, the stores, and the content-language classifier with its Arabic-aware normaliser. A few small, boring libraries do the rest: **idb** for IndexedDB, **Valibot** for schemas shared by client and server, **hls.js** loaded only when needed, and **lean-qr**. In v0.1 the server is **Caddy 2.11** only. From v0.2 the companion runs **Fastify 5** on Node 26 (from NodeSource's apt repository), managed by **systemd** as a production and a staging instance. Tests use **Vitest 5** for unit and component tests, anonymised provider fixtures with a **mock provider server**, and **Playwright** for end-to-end tests driven only by remote keys. A **Chromium 79 self-test** guards the TV floor. The gates are sized for one household: a short per-PR list, a nightly list, and one pre-push hook. Every dependency is at least 14 days old.

### 0.1 Stack at a glance

| Layer | Choice | Line (exact pins in `toolchain-lock.md`) |
|---|---|---|
| Runtime and package manager | Node.js LTS "Lithium"; pnpm (native binary) | Node 26; pnpm 12 |
| Language | TypeScript, one compiler | 6.0 |
| Web build | Vite (Rolldown + Oxc), Lightning CSS, `@preact/preset-vite` | Vite 8 |
| UI runtime | Preact (core + hooks, no `compat`) | **10** |
| In-house runtime pieces | Focus engine, virtualiser, hash router + navigation stack, worker RPC, `ReadableStore`, i18n catalogues, content-language classifier + Arabic normaliser | — (ADR-0017, ADR-0019) |
| Libraries in the web build | idb · Valibot · hls.js (lazy) · lean-qr (lazy, v0.2); the icons are self-drawn (§3) | 8 · 1 · 1.7 · 2 |
| Styling | CSS Modules + design tokens as CSS custom properties; Lightning CSS for targets | — |
| Static server (Step A onwards) | Caddy, official apt repository | 2.11 |
| Companion server (v0.2) | Fastify + `@fastify/rate-limit`, pino logging, Valibot; bundled with Rolldown; Node from NodeSource apt; systemd | Fastify 5 |
| Later server additions | `node:sqlite` (sync DB); jellyfin-ffmpeg with VAAPI (relay) | resolved when the work starts |
| Unit and component tests | Vitest, `@vitest/browser-playwright`, happy-dom, `@testing-library/preact` | Vitest 5 |
| End-to-end tests | Playwright, `@axe-core/playwright` (nightly) | 1.65 |
| Lint and format | ESLint + typescript-eslint, eslint-plugin-compat, eslint-plugin-no-unsanitized, Prettier, Stylelint, dependency-cruiser, es-check; knip (nightly) | ESLint 10, typescript-eslint 8 |
| Workflow | one plain pre-push hook; PR-title check in CI; git-cliff at release only | — |
| CHiQ launcher (v0.1, `DIST-07`) | Plain Kotlin Android project, Gradle wrapper, built in GitHub Actions | §4.2 |
| Later Android TV APK | Capacitor + a custom Kotlin plugin around Media3 | resolved when the work starts |
| Later LG `.ipk` | `@webos-tools/cli` (`ares-*`) | resolved when the work starts |

### 0.2 Key decisions

| # | Decision | Main reason | ADR |
|---|---|---|---|
| T1 | **Preact 10** is the UI runtime; Preact 11 only if G0b proves it's needed | Measured at 6.3 KB (core + hooks), the same as 11 for our purposes; a mature major; supports far older engines than Chromium 79. JSX needs no extra compiler. Trivial to bind to external stores. | [0014](adr/0014-ui-runtime-preact.md) |
| T2 | **pnpm 12 workspaces, no Turborepo** | Six to eight packages with builds of a few seconds; a task runner adds little | [0015](adr/0015-toolchain-and-build-floor.md) |
| T3 | **TypeScript 6 only** | One compiler and one API for every tool. typescript-eslint supports TS `< 6.1`. TypeScript 7 is faster but has no API yet; revisit when typescript-eslint supports it (CTO M-4, M-5). | 0015 |
| T4 | **Vite 8 with explicit `chrome79`/`ios16` targets and no legacy plugin** | Chromium 79 already counts as "modern" for Vite (it needs Chrome ≥ 64). The legacy plugin would add inline scripts that break `script-src 'self'`. | 0015 |
| T5 | **The data worker is a classic worker** (`worker.format: 'iife'`) | Module workers arrived in Chrome **80**, one version above our floor | 0015 |
| T6 | **Four layers enforce the platform floor**: TS `lib`, compat lint, Oxc lowering, then es-check on the built output | No single tool catches everything, especially in dependencies | 0015 |
| T7 | **Precompress gzip only; budgets measured in gzip** | Browsers advertise Brotli only over HTTPS, and our pages are plain HTTP (ADR-0013). ADR-0010 now says the same (CTO C-2). | 0015 |
| T8 | **In house**: focus engine, virtualiser, router, worker RPC, stores, i18n catalogues, content-language classifier and Arabic normaliser. **Libraries**: idb, Valibot, hls.js, lean-qr (the icons are self-drawn, `UI-02a`) | The in-house pieces carry our hard requirements (index-based focus, a consumable Back, AbortSignal over RPC, typed keys, identical classification on device and server) and are each 50–600 lines. Where the libraries fit, they're small and maintained. | [0017](adr/0017-build-vs-buy-runtime-pieces.md) |
| T9 | **No TanStack Query, Zustand, Dexie, Comlink, TanStack Virtual, MSW, Tailwind, i18next** | Each one duplicates something the architecture already owns, breaks a budget, or doesn't support Chromium 79 (Tailwind 4 needs Chrome 111) | 0017 |
| T10 | **Companion (v0.2): Node 26 + Fastify 5 + Valibot**, bundled with Rolldown, run by systemd as `salon-companion@prod` and `@staging` behind Caddy 2.11; index builds in `worker_threads` | Schema validation, rate limiting and redacting logs come built in or as official plugins. Same language and core as the client (ADR-0002). | [0016](adr/0016-companion-server-stack.md) |
| T11 | **Provider fixtures go through a `FixtureTransport` and a mock provider server** | The `HttpTransport` port makes fetch interception (MSW) unnecessary. Only a real HTTP server can test `<video>`, 302 redirects and the single-connection rule. | — |
| T12 | **Later APK: Capacitor plus our own small Kotlin plugin** (Media3 Activity, Keystore, keys) | No maintained Capacitor Media3 plugin exists (research §3.2). `EncryptedSharedPreferences` is deprecated. | — (later spike) |
| T13 | **Conservative versions**: newest release at least 14 days old, enforced by pnpm's `minimumReleaseAge` | Several planned pins were days old at planning time (CTO M-5) | 0015 |
| T14 | **Lean gates**: short per-PR list, nightly list, one pre-push hook; no lefthook, no commitlint; git-cliff at release only; E2E for P1 journeys and TV-only behaviour only | Sized for one household and a slow laptop (CTO M-4) | 0015 |

### 0.3 Facts verified on 2026-12-07 that shape these choices
1. **TypeScript 7.0** (2026-07-08) is the native Go compiler, and it **has no programmatic API**; a new API is expected in 7.1. typescript-eslint 8.74.0 declares `typescript >=4.8.4 <6.1.0`. So TypeScript 6 (6.0.3) is the one compiler → T3.
2. **Vite 8** (2026-03-12) bundles with Rolldown and lowers syntax with the **Oxc** transformer. Its default target is "Baseline widely available", which means Chrome 111, so **the target must be set explicitly**. Vite still needs native ESM dynamic import and `import.meta` (Chrome ≥ 64), which Chromium 79 has → T4.
3. **Module workers need Chrome 80** → T5.
4. Oxc's lowering list doesn't include **private methods** (Chrome 84). We ban `#private` class members and use TypeScript's `private` instead (§1.6).
5. **Lightning CSS** turns unsupported logical properties into physical ones under **`:dir()`**, which Chromium 79 lacks. We write only the logical **longhands** that Chromium 79 supports natively, and Stylelint enforces it (§1.6).
6. Browsers **don't advertise Brotli over plain HTTP** → T7.
7. **Preact 11** (2026-09-30) officially supports Chrome ≥ 71; **Preact 10.29.8** (2026-08-01) runs on much older engines. Both are about 6.3–6.4 KB gzip for core + hooks → T1.
8. **Tailwind CSS 4** needs Chrome 111, Safari 16.4 and Firefox 128, so it's excluded.
9. **Capacitor 9** (9.0.0 on 2026-11-30) raises **minSdk to 26** (Android 8.0). Relevant Later only; the v0.1 launcher is a plain Android project with minSdk 24.
10. **AndroidX `security-crypto`** (`EncryptedSharedPreferences`) is deprecated with no further releases. A later APK's secret store uses the AndroidKeyStore directly.
11. **Node 26** has been Active LTS since 2026-10-28 (end of life 2029-04-30). TypeScript type stripping is **stable**, and `node:sqlite` is a release candidate that needs no flag. The newest Node 26 release at least 14 days old is 26.13.1 (2026-11-10).
12. **pnpm 12** (2026-08-26) is a Rust rewrite that runs as a **native binary with no Node.js needed**. It refuses unreviewed dependency build scripts by default (`strictDepBuilds: true`), and `minimumReleaseAge` defaults to 1 day (in minutes; UNVERIFIED that the name and unit are unchanged in 12.23.0).

---

## 1. Language and tooling

### 1.1 What we use and why
Every version is exact (`savePrefix: ''`), shared through the pnpm **catalog** in `pnpm-workspace.yaml`, and listed with its release date in [`toolchain-lock.md`](toolchain-lock.md).

**Toolchain (dev only)**

| Tool | Line | Licence | Role | Runs |
|---|---|---|---|---|
| Node.js | 26 LTS "Lithium" | MIT | Laptop and CI; CT 110 only from v0.2 (NodeSource apt) | — |
| pnpm | 12 | MIT | Workspaces, lockfile, supply-chain policy | — |
| TypeScript | 6.0 (`typescript`, no alias) | Apache-2.0 | `typecheck` gate and the API for typescript-eslint | pre-push, PR |
| Vite | 8 | MIT | Web build and dev server | PR |
| `@preact/preset-vite` (+ `@babel/core` 7 as its peer) | 2.10 | MIT | JSX settings, HMR (prefresh) in development | — |
| Rolldown | 1 | MIT | Companion server bundle (v0.2) | PR |
| Lightning CSS | 1.33 (through Vite) | MPL-2.0 (build tool only) | CSS lowering and minifying | PR |
| ESLint / typescript-eslint | 10 / 8 | MIT | Lint | pre-push, PR |
| eslint-plugin-compat | 7 | MIT | Web APIs newer than the browserslist targets | pre-push, PR |
| eslint-plugin-no-unsanitized | 4 | MPL-2.0 (dev only) | Bans `innerHTML` and similar sinks | pre-push, PR |
| `@vitest/eslint-plugin`, eslint-config-prettier | 1.6, 10 | MIT | Test lint; turns off formatting rules | pre-push, PR |
| Prettier | 3 | MIT | Formats TS, CSS, Markdown, YAML, JSON | pre-push, PR |
| Stylelint + `stylelint-config-standard` | 18 + 41 | MIT | CSS lint | pre-push, PR |
| `stylelint-plugin-logical-css`, `stylelint-no-unsupported-browser-features` | 2, 8 | MIT | Logical properties; compatibility (including flexbox `gap`) | pre-push, PR |
| dependency-cruiser | 18 | MIT | Layer and import boundaries (architecture §3.1) | pre-push, PR |
| es-check | 9 | MIT | Syntax and features of the built output against `chrome 79`, `ios_saf 16` | PR |
| browserslist | 4 | MIT | One source of truth for the targets | — |
| knip | 6 | ISC | Unused files, exports and dependencies | nightly |
| git-cliff | 2 | MIT OR Apache-2.0 | Changelog and next version from the squash-merged PR titles | release |

**Shipped in the web build**

| Package | Line | Licence | Size | Loaded |
|---|---|---|---|---|
| preact (core + `preact/hooks`) | **10** | MIT | 4,852 + 1,561 B gz (measured, 10.29.8) | First download |
| idb | 8 | ISC | 3.3 KB gz full file (measured); less after tree-shaking | First download (main thread and worker) |
| valibot | 1 | MIT | Tree-shaken; roughly 1–3 KB for our schemas (estimate) | First download, partly |
| hls.js | 1.7 | Apache-2.0 | 185.0 KB gz full minified build (measured, 1.7.4); 117.1 KB light | Lazy, only where a route needs it |
| lean-qr | 2 | MIT | 3.5 KB gz (measured) | Lazy (handoff screen, v0.2) |
| lucide-static | — | ISC | **Not used:** `UI-02a` draws the icons (§3) | — |
| mpegts.js | — | Apache-2.0 | 60.4 KB gz (measured, 1.8.2) | **Not planned.** Optional later engine (architecture §8.3). |

**Companion server (v0.2)**

| Package | Line | Licence | Role |
|---|---|---|---|
| fastify | 5 | MIT | HTTP framework (OpenJS Foundation) |
| `@fastify/rate-limit` | 11 | MIT | Per-address limits (handoff: 5 wrong codes a minute) |
| pino (comes with Fastify) | 10 | MIT | JSON-lines logs with `redact` |
| valibot | 1 | MIT | Schemas shared with the client (§3, "Schemas" row) |
| Caddy | 2.11, official apt repository (Step A) | Apache-2.0 | Static files, headers, reverse proxy |
| `node:sqlite` (Later) | Node 26 built-in, release candidate | MIT | Sync database. Fallback: better-sqlite3. |
| jellyfin-ffmpeg (Later) | 8.1 | GPL-3.0 (server only, never distributed) | Relay remux and transcode with VAAPI |

**Testing (dev only)**

| Package | Line | Licence | Role |
|---|---|---|---|
| vitest, `@vitest/coverage-v8`, `@vitest/browser-playwright` | 5 | MIT | Unit, component, browser-mode tests, coverage |
| happy-dom | 21 | MIT | DOM emulation for `focus` and `ui` |
| `@testing-library/preact` | 3.2 (supports Preact 10) | MIT | Component tests |
| `@playwright/test` | 1.65 | Apache-2.0 | End-to-end, performance and accessibility runs |
| `@axe-core/playwright` | 4.14 | MPL-2.0 (dev only) | Accessibility checks (nightly) |

**Native shells**

| Item | When | Notes |
|---|---|---|
| The Android app (`apps/android`; ADR-0021) | `AND-02` | Plain Kotlin, `androidx.webkit`, `androidx.media3`, Gradle wrapper, in GitHub Actions; no Capacitor, no FFmpeg (the ready-made build is **GPL-3.0**). Android 8 (26) and WebView 83 at least. Versions: ADR-0021 §10, with the 14-day rule. |
| `@webos-tools/cli` | Later (or earlier if the LG browser fails the G0a go criteria) | Apache-2.0, Node ≥ 20, dev only |

### 1.2 Node.js and pnpm
- **Node 26 LTS on the laptop and in CI.** The root `package.json` declares `engines.node: ">=26.13.1 <27"` and `devEngines.runtime` (the pinned Node version from `toolchain-lock.md`). `engineStrict: true` makes a mismatch fail. Node 24 (maintenance LTS until 2028-04-30) is an acceptable fallback.
- **The laptop already has Node 26.14 and `gh` in user space** (OD-05); it has no sudo. pnpm 12 is installed with its standalone script into the user's home. UNVERIFIED: the exact `devEngines.runtime` flow on Linux Mint 22.3. The fallback is **mise**, also in user space.
- **The server gets Node only in v0.2** (NodeSource apt, one major, ADR-0016). Step A and v0.1 need no Node on CT 110.
- **`pnpm-workspace.yaml`** (illustration):
  ```yaml
  packages: [packages/*, apps/*, server/*, e2e, tools]
  catalog:                      # one version per dependency across the repo (values from toolchain-lock.md)
    preact: 10.29.8
    valibot: 1.5.0
    vitest: 5.1.1
  savePrefix: ''                # exact versions (PRD S8)
  engineStrict: true
  minimumReleaseAge: 20160      # 14 days, in minutes (UNVERIFIED name/unit in pnpm 12; FND-02 checks)
  trustPolicy: no-downgrade     # fail if a package's provenance gets weaker
  allowBuilds: {}               # dependency install scripts: deny unless reviewed in a PR
  ```
  Native binaries (Rolldown, Oxc, Lightning CSS) arrive as optional dependencies and need no install scripts. Every new entry in `allowBuilds` is reviewed in the pull request.

### 1.3 TypeScript
**One install, one configuration: TypeScript 6** (`typescript`, the version in `toolchain-lock.md`). No alias, no second compiler.
- `pnpm typecheck` runs `tsc --noEmit -p` on each package's `tsconfig.json`, in parallel.
- ESLint's type-aware rules use the same install.
- **Revisit TypeScript 7** when typescript-eslint supports the TS 7 API and that release is itself at least 14 days old. The change is then the compiler package and one script.

**Baseline compiler options** (`tsconfig.base.json`): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `isolatedModules`, `erasableSyntaxOnly`, `allowImportingTsExtensions` + `noEmit`, `moduleResolution: "bundler"` (`"nodenext"` for the server), `jsx: "react-jsx"` + `jsxImportSource: "preact"` in UI packages. We don't use `baseUrl`, `moduleResolution: node` or `target: es5` (TypeScript 7 rejects them, so avoiding them keeps the later move cheap).

**`lib` per package: the first layer of the Chromium 79 floor**

| Package | `lib` | Why |
|---|---|---|
| `packages/core` | `ES2020` only, **no DOM**, plus a tiny ambient `env.d.ts`: the Chromium 79 subset of `AbortSignal`, `AbortController`, `URL`, `URLSearchParams` and `TextDecoder` (03 §3.4.7); timers go through the `Clock` port | Runs on the main thread, in the worker and in Node (ADR-0002). The ES2020 lib hides `Array.prototype.at`, `String.prototype.replaceAll`, `Promise.any`, `Object.hasOwn` and `WeakRef` at type level, and all of them are newer than Chromium 79. |
| `packages/focus`, `ui`, `platform-web`, `apps/web` | `ES2020`, `DOM`, `DOM.Iterable` | The DOM lib includes newer APIs such as `structuredClone`, so eslint-plugin-compat catches those (§1.6) |
| Data worker entry | `ES2020`, `WebWorker` | |
| `server/*`, `tools`, `e2e` | `ES2024` + `@types/node` (26 line) | Node only |

**Two style rules from the toolchain.**
1. **Erasable syntax only:** no `enum`, no `namespace` with values, no parameter properties. Use string unions and `as const` objects.
2. **Relative imports carry their extension** (`./clean-title.ts`). Then the core runs unchanged under Node's built-in type stripping: in server development, in `tools/` scripts and in quick experiments.

### 1.4 Monorepo
- **pnpm workspaces**, one lockfile, one version for the whole product (ADR-0002). Package scope **`@salon/`**. Folder tree in §7.1.
- **Internal packages are consumed as TypeScript source.** Each `package.json` has `exports` pointing at `src/*.ts` (subpath exports such as `@salon/core/sources/xtream`). There's no per-package build step: Vite and Vitest compile the source directly, and the server is bundled (§5.2). The result is faster feedback, no stale `dist/` folders and no build ordering.
- **No Turborepo or Nx.** With 6–8 packages, `pnpm -r --parallel` runs type checks and lint, Vitest projects run all the tests in one process, and the web build takes seconds. **Revisit when** the full local `pnpm verify` takes more than 5 minutes on the laptop, or CI more than 10 minutes.

### 1.5 Building the web client (Vite 8)

| # | Decision | Detail |
|---|---|---|
| B1 | **Targets** | `.browserslistrc` is the source of truth: `chrome >= 79`, `ios_saf >= 16`, `safari >= 16`, `last 2 firefox versions`, `last 2 chrome versions`, `last 2 edge versions`. `tools/targets.ts` turns it into Vite's `build.target: ['chrome79', 'safari16', 'ios16']` for the JS. **The CSS needs the targets twice** (corrected 2026-12-21, `BUG-CSS-IS-1`, #29): `build.target` also sets `build.cssTarget`, but Vite hands that to Lightning CSS **for the minifier only**. The step that compiles CSS Modules reads `css.lightningcss.targets`, whose default is newer than our floor (Chrome 111), and it wrote `:is()`, which makes Chromium 79 drop the whole rule. So `toLightningCssTargets()` in the same file fills `css.lightningcss.targets` from the same source. When the G0a probe reports the real LG engine, only this file changes. |
| B2 | **No `@vitejs/plugin-legacy`** | Chromium 79 supports ES modules, dynamic `import()` and `import.meta`, so Vite treats it as a modern browser. The legacy plugin would add a second SystemJS build, **inline scripts** (which conflict with `script-src 'self'`) and core-js. **It's used only if GA-2 fails on the LG browser**, and then only for that profile. |
| B3 | **The data worker is a classic worker** | `new Worker(new URL('./data-worker.ts', import.meta.url))` with no `{ type: 'module' }`. `worker.format` stays `'iife'`, Vite's default. The worker is one file, with no code splitting inside it; since `CORE-18c` the categories' language rules, and since `US-72` the themes of Salon's own categories, are a second classic script, which it loads with the first category list (`importScripts`); `tools/check-category-tagger.ts` runs the built one. |
| B4 | **Versioned asset paths** | `base: '/r/<buildId>/'`, with **`buildId` = `YYYYMMDD-HHMM-<git short sha>`** (UTC build time; CTO C-5, ADR-0009). `build.manifest: true`. A small in-repo plugin writes `version.json` (`version`, `buildId`, `builtAt`, `mode: 'production' \| 'test'`, `apiVersion`, data versions). `index.html` is the only file served from the root. **The files' names have no hash** (since 2027-01-02, `CHORE-BUDGET-3`): each build has a folder of its own, and a `buildId` is never used again, so the path already says which version it is. Vite writes the name of every lazy file into the entry (about 230, for its preloads), and gzip can't shorten a hash: they were 2.5 KB of the first download, and `check-budgets` refuses them. The Android app keeps them, because every version of it serves its files at one address. |
| B5 | **gzip precompression only** | `tools/precompress.ts` (Node `zlib`, level 9) writes `*.gz` for JS, CSS, HTML, SVG, JSON and the manifest above 1 KB. Caddy serves them with `precompressed gzip`. No `.br` files: browsers don't advertise Brotli on plain-HTTP pages. They come back only with HTTPS mode (ADR-0018). |
| B6 | **Budgets measured in gzip** | `tools/check-budgets.ts` reads the Vite manifest. First download = the entry chunk, its static imports, and the data worker. Lazy = each dynamic import. The build fails above the PRD §5.1 limits: 150 KB first JS, 60 KB per screen, 50 KB of the app's own images, 400 KB first load in total. The rules that read a category's name, which the data worker loads with the first category list, have 18 KB of their own (`CORE-18c`: 12 KB for the languages; `US-72`: 6 more for the themes). CSS has two lines (`CHORE-BUDGET-1`; accepted by the tech lead in `DOC-0020`, 2026-12-20, and written into PRD §5.1): **15 KB entry CSS** (the stylesheets `index.html` links: the entry's and its static imports', which block the first paint) and **64 KB for all CSS files** (45 at first, up to 70 while old and new screens lived side by side: `UI-21`, `UI-14`, `CHORE-BUDGET-3`; `UI-20` deleted what was left of the old ones and set it just above the 62.8 KB that stand, 2026-12-26). Each lazy screen's stylesheet is its own gzip file and pays the restart of gzip's dictionary (all the CSS as one file comes to about two thirds of the per-file sum), so the total grows with every screen even when no device loads it all. `@salon/ui` and `@salon/core` declare `sideEffects` (CSS only; none) so the first download takes only what the first screen uses; `tools/side-effects.test.ts` keeps them true. **Parts kept out by name** (`CHORE-SIZE-17`): `LAZY_PARTS` in `tools/check-budgets.ts` names the modules that load with what uses them, each with a text only it has, and the build fails when one is in the first download again (one import too many brings a module back whole). Since `CHORE-SIZE-18` an entry can say `partOf`, the screen it is a part of, whose chunk it may not be in either; and a text that is in no file of the build fails too, since it would prove nothing. With `inWorkerToo` (`CHORE-BUDGET-3`) a module that the data worker needs at the start is kept out of the page's own files only. **Fonts** get two lines of their own in `UI-13` (OD-22, PRD §5.1): the preloaded Latin file, which also counts in the first load, and the Arabic one. |
| B7 | **Lazy chunks** | Every route screen; the hls.js engine and its worker; the QR code (v0.2); Settings, Diagnostics and Import/Export; the French catalogue when it isn't the active locale. Since `CHORE-SIZE-17` also the reader of pasted logins (asked for as the login form or the phone's sending screen opens, which don't wait for it), the reader of a subtitle file (when a file is chosen) and Data and privacy's actions (with Settings); the expiry banner is in Home's chunk. Since `CHORE-SIZE-18` the player's screen has three parts of its own: the channel list (`guide-part`) comes with it when a channel opens and the fingers' gestures (`touch`) on a touch screen, and the screen waits for both; what a press opens (`sheets-part`: ⋯ More, the menus of sound and subtitles, the sources, the link) comes once the picture has played for 2 s. **A stylesheet that failed is asked for again** by the next try: Vite's own loader remembers it as done, so `tools/retry-styles.ts` changes two places of it, and stops the build when Vite words them differently. A failure is caught outside a function that awaits the import, never on the `import()` itself: the build moves that handler inside Vite's wait for the stylesheets, and one that fails goes past it (a lint selector refuses it, `CHORE-SHELL-17`). Since `CHORE-BUDGET-3` also what only a press on an account needs: the login form's check and its Save (`login-parts`, with the reader of pasted logins) come as the form opens; the changes of the saved accounts (`account-changes`) and the page's own `fetch` transport (`fetch-transport`, which only the companion's calls use) come once the first screen has painted, so that no press waits for them. Engines are never in the first download (US-43 AC2). |
| B8 | **CSP-friendly output** | Vite injects its module-preload polyfill into the entry chunk, not inline. CSS goes into files. hls.js's transmuxer worker is **served from our origin** (`workerPath`), so the CSP is `worker-src 'self'` with **no `blob:`** (CTO C-3, architecture §7.3). `media-src` keeps `blob:`, because MSE playback uses `blob:` media URLs. The hand-written G0a probe runs hls.js with `enableWorker: false` instead (its own CSP, architecture §7.3). |
| B9 | **TVs always load a built app** | The dev server doesn't lower syntax to the target. It also serves ES modules and module workers, which Chromium 79 can't run. Testing on a TV means `vite build` (production or test mode) deployed to the **staging channel**, or `vite preview`. |
| B10 | **Staging channel** | Caddy serves the staging origins (`http://<lan-address>:8080/`, `http://salon.<tailnet>.ts.net:8080/`) from the `web/staging` symlink in the same CT (ADR-0009, ADR-0010, infrastructure §3.9). Different origins, so separate storage; it can't damage the household's library. **Staging only ever uses the QA account** (OD-02 D-8). `salon-activate --channel staging <buildId>` deploys there; promoting to production reuses the same `buildId`. **Test-mode builds** (test hooks, perf exposure, the QA reporting client) may run on staging only; production refuses them. |
| B11 | **Short class names** | In a build (production and test mode), `tools/short-class-names.ts` gives every CSS Modules class and animation two or three characters: a prefix for the file, then the class's number in it (`CHORE-CSS-16`: 3.6 KB of the 45 KB for all CSS). The names depend on the sources only, never on the order Vite reads them in, so the same commit gives the same bytes on every machine. Vite's `css.modules.generateScopedName` isn't used: Vite reads it only when PostCSS compiles the CSS Modules. The dev server and the tests keep readable names. **To find a class seen on staging:** check out the commit in the `buildId`, run `pnpm build` and look it up in `dist/class-names.json` (`"aB": "packages/ui/src/components/….module.css .button"`), which is never deployed. `pnpm styles:unused` lists the classes and tokens nothing uses; `pnpm verify` runs it and fails on a class (`UI-19`). |
| B12 | **The Android app's page** | `apps/web/vite.android.config.ts` builds the same app with its own entry, data worker and platform pieces into `dist/android`, which the APK packs as it is (`AND-03`; ADR-0021 §2). `app.ts` takes what depends on the platform from `apps/web/src/platform/`, and this build puts `src/android/platform.ts` in its place. A word or a row that only the app has is behind `import.meta.env.SALON_ANDROID`, a literal in each build, so the web's files have nothing of it (`packages/ui/src/assets.d.ts`). Paths start at `/`, no `.gz`, no source map. `pnpm build` makes it after the web's, and changes nothing in `dist/web`. `pnpm build:check` begins with `pnpm build:check:android`: the layout (`tools/check-android-build.ts`), es-check at WebView 83 (`.escheckrc.android`), the CSS floor. Then SEC-08 reads `dist/android` with `dist/web`: that is in `pnpm build:check` and `ci.yml`, not in `android.yml`, which runs the first command alone. No size budget. |

```ts
// apps/web/vite.config.ts (illustration of the decisions above, not final code)
export default defineConfig(({ mode }) => ({
  base: `/r/${buildId}/`,                 // buildId = YYYYMMDD-HHMM-<sha>
  plugins: [preact(), versionJson({ buildId, mode })],
  build: { target: targets, manifest: true, sourcemap: 'hidden' },   // tools/targets.ts: chrome79, safari16, ios16
  css: {
    transformer: 'lightningcss',          // also the minifier, with cssTarget = build.target
    lightningcss: { targets: toLightningCssTargets(targets) },   // the CSS Modules step (B1)
  },
  worker: { format: 'iife' },             // classic worker: module workers need Chrome 80
}));
```
`@preact/preset-vite` peer-depends on `@babel/core`. If Babel noticeably slows builds on the laptop, switch to Vite's built-in Oxc JSX (`oxc.jsx`, `importSource: 'preact'`) plus `@prefresh/vite` for hot reload. UNVERIFIED: which one is faster on this machine.

### 1.6 Enforcing the Chromium 79 floor (ADR-0013), layer by layer

| Layer | Tool | Catches | Runs |
|---|---|---|---|
| 1. Types | TS `lib: ES2020` (§1.3) | ES2021+ built-ins: `.at()`, `replaceAll`, `Object.hasOwn`, `Promise.any`, `WeakRef` | Editor, pre-push, PR |
| 2. Lint | **eslint-plugin-compat** (reads `.browserslistrc`) | Web APIs newer than the targets (`structuredClone`, `requestVideoFrameCallback`, …) unless a feature check guards them | Editor, pre-push, PR |
| 2. Lint | Local rule `salon/no-secure-context-api` | `crypto.subtle`, `crypto.randomUUID`, `navigator.clipboard`, `navigator.serviceWorker`, `caches`, `navigator.storage.persist/estimate`, `navigator.wakeLock` (ADR-0013 §2) | Same |
| 2. Lint | `no-restricted-syntax` on `PrivateIdentifier` | `#private` fields and methods. Oxc doesn't list private-method lowering, and Chromium 79 lacks private methods. Use TS `private`. | Same |
| 3. Transform | Oxc through `build.target` | Optional chaining, `??`, logical assignment, class static blocks, and so on, lowered for Chromium 79. Top-level `await` in the client is a build **warning**, which we turn into an error. | Build |
| 4. Output | **es-check** `--checkBrowser --browserslistQuery "chrome 79, ios_saf 16" --checkFeatures` on `dist/web/**/*.js` (`chrome 83` on `dist/android/**/*.js`) | Anything that slipped through, **including dependencies** (Oxc turns regex literals into `RegExp` calls without polyfills, and some packages ship newer syntax) | PR |
| CSS 1 | Stylelint: `stylelint-plugin-logical-css` (no physical properties), `property-disallowed-list` for the logical **shorthands** (`margin-inline`, `margin-block`, `padding-inline`, `padding-block`, `inset`, `inset-inline*`, `inset-block*`), `aspect-ratio`, `:focus-visible`, `:is()`, `:where()`, `@layer`, `@container`, `backdrop-filter`, `filter` on TV styles | CSS that Chromium 79 can't apply, plus UX performance rules (UX §2.9) | Editor, pre-push, PR |
| CSS 2 | `stylelint-no-unsupported-browser-features`, with **flexbox `gap` as an error** (it replaces the old local `no-flex-gap` rule); other findings are warnings | Anything else the compatibility data knows about. UNVERIFIED: that it tells flexbox `gap` from grid `gap`; if not, flex rows space their children with margins and grid `gap` is allowed by an explicit ignore. | Pre-push, PR |
| CSS 3 | Lightning CSS with the floor's targets in both steps: `css.lightningcss.targets` (CSS Modules) and `build.cssTarget` (minifier), B1 | Lowers nesting, colour functions, media query ranges, vendor prefixes. **Logical properties are not left to it**, because it falls back to `:dir()` (Chrome 120). | Build |
| CSS 4 | `tools/check-css-floor.ts` (in `pnpm build:check`) | `:is()`, `:where()`, `:has()`, `:dir()`, `@media not (…)` and a range such as `(width < …)` in the built CSS: what the transform or a dependency can still write. Stylelint (CSS 1) sees the sources only | PR |
| Runtime | **Chromium 79 self-test** (§6.6), the G0a probe and the G0b walking skeleton on the real TVs; every E2E and self-test run **fails on any `securitypolicyviolation` event** (this replaces the old local `no-style-string` rule) | What static checks can't see: worker + IndexedDB, CSP, layout | Nightly, release, Gate 0 |

`inset-inline-start` and its relatives (Chrome 87) aren't available, so the few absolutely positioned elements use `left`/`right` with a `[dir="rtl"]` override. This is an allowed exception, marked with a Stylelint disable comment that gives the reason.

### 1.7 Lint, format and architecture rules
- **ESLint 10 flat config** with typescript-eslint `recommendedTypeChecked` plus `no-floating-promises` and `no-explicit-any` as errors, eslint-plugin-compat, `no-unsanitized` (bans `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`; architecture §7.2), `@vitest/eslint-plugin`, the core `no-console` rule in `src/` (logging goes through the `Logger` port) and eslint-config-prettier. No stylistic rule sets: Prettier owns formatting.
- **Four local safety rules** in `tools/eslint-rules/`, each about 20–60 lines with its own test (CTO M-4):

  | Rule | Enforces |
  |---|---|
  | `salon/no-secure-context-api` | ADR-0013 |
  | `salon/no-list-all-items-on-device` | `listAllItems` is called only under `server/` (ADR-0004 §5) |
  | `salon/no-raw-stream-url-log` | Bans passing `PlaybackSource.url` to the logger or to storage |
  | `salon/no-jsx-literal-text` | No hard-coded UI text in JSX or in `aria-label`/`title` props. Strings come from the catalogue (US-61 AC1). |

  The former `no-flex-gap` and `no-style-string` rules are replaced by Stylelint's compatibility check and the runtime CSP-violation check (§1.6). The former `no-console` rule is ESLint's own.
- **Accessibility lint:** `eslint-plugin-jsx-a11y` hasn't been released since 2024-10 and declares ESLint ≤ 9, so we don't use it. Accessibility is checked by axe nightly (§6.5) and by the UX checklist.
- **Prettier** formats everything, including the Markdown docs. Settings: `printWidth: 100`, `singleQuote: true`, `trailingComma: 'all'`.
- **dependency-cruiser** enforces architecture §3.1 as rules:
  - `domain` imports nothing (so the Arabic-aware normaliser, which the classifier calls, lives in `core/domain/text`, and `core/search` imports it from there; ADR-0019 §7)
  - `core/*` never imports `focus`, `ui`, `platform-*`, `preact` or Node built-ins
  - `ui` and `features` never import `core/sources`, `core/data` or `platform-*`
  - only `apps/*` and `server/*/src/main.ts` import `platform-*`
  - nothing outside the test packages imports `test-fixtures`
  - no cycles
  - `server/` may import `core` but not `ui`
  - `tools/gate0-probe/` imports nothing from the workspace (it's hand-written and stand-alone)
- **knip** finds unused files, exports and dependencies (nightly).
- **Rejected:** **Biome**, because it lacks equivalents of compat, no-unsanitized, typed rules and our local rules. **oxlint**: a second linter adds configuration. Revisit if ESLint takes more than 60 s on the laptop.

---

## 2. UI framework and spatial navigation

### 2.1 Decision: Preact 10 (ADR-0014)
Architecture §10.1 requires a UI runtime of **≤ about 20 KB compressed** that works with external `get + subscribe` stores and lazy screens.

| Option | Line (release) | Runtime size | Chromium 79 | Fit with our architecture | Verdict |
|---|---|---|---|---|---|
| **Preact 10** | 10.29.8 (2026-08-01) | **4,852 + 1,561 B gz** core + hooks (measured) | Yes, it supports far older engines | JSX through Oxc, so no extra compiler in production. The React mental model is widely known. Binding `ReadableStore` is a 10-line hook. `@testing-library/preact` supports it. | **Chosen** |
| Preact 11 | 11.3.0 (11.0.0: 2026-09-30) | 4.9 KB gz core + 1.5 KB gz hooks (measured) | Officially Chrome ≥ 71 | Same model; a young major | **Only if G0b proves it's needed** (size or a TV bug it fixes) |
| Solid 2 | 2.0.5 (2.0.0: **2026-11-17**) | `solid.js` 11.9 KB + `@solidjs/web` 21.5 KB gz as unminified files (measured) | UNVERIFIED | Fine-grained updates are attractive on weak CPUs, but the major is **3 weeks old** and its JSX compiler is a Babel plugin | Rejected. Revisit Later if profiling shows render cost. |
| Svelte 5 | 5.60.2 | Grows with each component | UNVERIFIED | Compiler plus runes put logic inside `.svelte` files, which blurs the framework-free screen models | Rejected |
| React 19 | 19.3.1 | `react` 4.5 KB gz + `react-dom/client` **107.9 KB gz as published** (unminified; about 55–60 KB gz after minification, estimate) | OK | It alone would take 40 % or more of the 150 KB first download | Rejected (architecture §10.1) |

**Why Preact is fast enough on a weak TV.** The hot path doesn't depend on the framework:
- **A focus move re-renders no components.** The focus engine (`packages/focus`) toggles one class and writes one `transform` on the scroll container (UX-4, anchored scrolling). It works by index, so it reads no layout on a key press.
- **Virtualised windows** keep the DOM under 1,500 elements (US-56), so a full diff is cheap whenever one does happen (opening a category, revalidation).
- **High-frequency values** (player position up to 4 times a second, countdowns, the clock) are bound in tiny leaf components, so only that text node updates.
- The rules: no `preact/compat`, and no `@preact/signals` (one reactive model: `ReadableStore`). Revisit signals only if a profile shows component re-renders as the bottleneck.

### 2.2 First-download budget (estimate, checked by B6)

| Part | Estimated gzip |
|---|---|
| Preact 10 core + hooks | 6.3 KB (measured) |
| idb (tree-shaken) + Valibot (our schemas) | ≈ 3 KB |
| App shell: router, navigation stack, input normaliser, focus engine, stores, RPC client, error table, update check | ≈ 20 KB |
| Home screen: rails, tiles, virtual list, placeholders, badges, language chips | ≈ 15 KB |
| Active UI catalogue (English or French) | ≈ 5 KB |
| **Data worker**: RPC server, scheduler, `CatalogueRepository`, cache, `XtreamSource`, the Arabic-aware normaliser (`core/domain/text`), idb. The content-language classifier and its rules load with the first category list (`CORE-18c`) | ≈ 32 KB |
| **Total** | **≈ 82 KB of 150 KB**, leaving about 68 KB of headroom |

With React DOM the same app would come to about 135 KB (estimate), leaving almost no headroom.

### 2.3 How the UI binds to the core
- The **core** exposes services and `ReadableStore<T>` (`get()` + `subscribe()`; architecture §3.4.4), implemented in house in about 60 lines, with a `derived()` helper.
- **Screen models** are plain TypeScript classes in `packages/ui/features/<id>/model.ts`. They don't depend on the framework and are unit-tested in Node or happy-dom. A model exposes stores and methods, and implements `snapshot()`/`restore()` for Back.
- **Views** are Preact function components. They read stores through `useStore(store)`, a hook built on `useState` + `useLayoutEffect`, so the subscription exists before the first paint. Views call model methods and never import services, sources or storage (dependency-cruiser).
- **Context:** one `AppContext` provider carries the platform, services and i18n. Nothing else is global.

### 2.4 Spatial navigation: in-house `packages/focus` (ADR-0006)

| Library | Version (2026-12-07) | Model | Index-based virtual grids? | Verdict |
|---|---|---|---|---|
| Norigin Spatial Navigation | 3.4.0 (React hooks) and the framework-agnostic `-core` 4.2.1 (2026-11-17, depends on lodash-es) | Registered components, **geometry** from measured layouts | No | Rejected. Revisit `-core` if our engine grows beyond about 800 lines. |
| BBC lrud-spatial | 0.0.18 (Apache-2.0, 3.0 KB gz) | **DOM geometry** (edges and distances) over the elements in the DOM | No: elements must exist | Rejected |
| BBC lrud | 8.0.0 (2022); the repository is **archived** | Logical tree | Needs one node per item | Rejected (unmaintained) |
| **In house** (`packages/focus`) | — | Logical tree: `item`/`row`/`column`/`grid`/`zone`/`trap`; rows, lists and grids move by **index**; geometry only inside small `layout: 'free'` zones from rectangles measured once per layout (CTO C-8); RTL-aware prev/next | **Yes** | **Chosen.** About 600 lines plus about 200 for the input normaliser. 90 % coverage target. Starts with a design PR (CTO M-9). |

---

## 3. State, data and UI infrastructure

| Concern | Choice | Size | Why | Rejected |
|---|---|---|---|---|
| Server state (provider data) | **`CatalogueRepository` in the data worker** (architecture §3.4.3): stale-while-revalidate, TTLs, in-flight deduplication, revalidation events | In the worker budget | It already *is* the server-state cache, off the main thread, with the 4-request scheduler | **TanStack Query**: it would duplicate the cache on the main thread and fight the worker's revalidation events |
| Client state | **In-house `ReadableStore`** + `derived()` in `core/app` | < 1 KB | The contract is already defined (architecture §3.5). Framework-free, so it runs in Node and in the worker. | **Zustand**: fine, but adds a second store API. **@preact/signals**: couples services to a UI library. |
| IndexedDB | **idb** behind the `Db` port (architecture §3.4.7), in `platform-web`; databases `salon-library`, `salon-cache`, `salon-diag` | 3.3 KB gz full; less tree-shaken | Promise wrapper, typed schemas, transactions; used on the main thread and in the worker | **Dexie** (30.4 KB gz): too large for the first download |
| Worker RPC | **In-house typed RPC** (`core/rpc`, about 150 lines): request/response, event channel, `AbortSignal` forwarding, `AppError` serialisation, plus an **in-process transport used by unit tests** (and in production only on a profile where GA-1 fails; ADR-0008 §5) | ≈ 1.5 KB | We need abort, typed errors and event streams | **Comlink** (last release 2024-11): no `AbortSignal`, callbacks need proxies |
| Virtualisation | **In-house `VirtualGrid` / `VirtualList`** in `packages/ui/virtual`: fixed row heights, the window computed **from the focused index** (TV) or from the scroll offset (touch and desktop); on TV a recycled pool of tile elements in slot order, on touch and desktop tiles keyed by index (architecture §3.5; `UI-04`, #37, #40) | ≈ 6.5 KB gz (5.9 JS + 0.6 CSS, measured in #40's review), in the lazy screen chunks | Rows and tiles have fixed sizes (UX §3.3), so the window is simple arithmetic. It never measures on a key press. | **TanStack Virtual**: driven by scroll events and measurement |
| Content languages | **In-house `CategoryLanguageClassifier`** (rules as data) and the **Arabic-aware normaliser** in `core/domain` (ADR-0019) | ≈ 3 KB with rules | Must run identically in the worker (v0.1) and on the server (v0.2); names are short and mixed-script | Generic language detectors (large, and wrong on 3-word names) |
| Search (v0.2) | **`core/search`** linear scan over pre-normalised rows, the same code on the server and in the worker fallback (ADR-0011), with the Arabic-aware normaliser from `core/domain/text` | In the worker | Identical ranking everywhere; P95 between 11 and 133 ms on 86k synthetic rows (`US-38`) | Reserve: **MiniSearch** behind the same `SearchEngine` function, **only if** server P95 exceeds 200 ms. **FlexSearch** and **Fuse.js** rejected. |
| Routing | **In-house hash router + navigation stack + history trap** (`packages/ui/shell`, about 250 lines; ADR-0006 §4) | ≈ 2 KB | Back must be *consumable* before navigation happens. Hash routes work on `http:`, `http://localhost` and `file://`. | **preact-iso**, **wouter**: they own the history |
| i18n | **Typed TypeScript catalogues** (§3.1) + `Intl.PluralRules` | ≈ 0.5 KB runtime + strings | Keys checked at compile time; French has to `satisfies Messages`; nothing parsed at run time | **i18next** (too large), **intl-messageformat**, **Lingui** (kept as fallback) |
| Styling | **CSS Modules + tokens as CSS custom properties**, Lightning CSS (§3.2) | 0 KB runtime | Zero runtime, scoped class names, Chromium 79-safe | **Tailwind 4** (Chrome 111+), vanilla-extract, CSS-in-JS |
| Schemas | **Valibot** in `core/schemas` | Tree-shaken, small | One schema each for: the import file, the handoff envelope, companion request and response bodies, settings. Used by client **and** server. | **Zod 4** (`zod/mini`) is the equivalent alternative |
| QR code (v0.2) | **lean-qr**, rendered as SVG, lazy | 3.5 KB gz | Small, MIT, no canvas, no network | **uqr** as the swap-in |
| Icons | **Self-drawn** SVG sprite of 50 icons in `packages/ui/src/icons` (`UI-02a`, #35; redrawn in `UI-13a` from [`design/icons/`](design/README.md): 74 symbols drawn, 29.5 KB, 6.3 KB gz, of which only the used ones ship; **no gradient in it**, Chromium 79 doesn't paint them from an external file), a separate same-origin file used with `<use href>`. `tools/build-icons.ts` and `lucide-static` are not needed; the `Icon` names stay if the sprite is ever generated from Lucide. | 12 KB (2.1 KB gz) | UX §2.10; zero JS; `currentColor`; no page elements | Icon fonts, runtime icon components, Lucide (no need while self-drawn) |
| Dates, times, numbers | **`Intl` only** (`DateTimeFormat`, `NumberFormat`, `PluralRules`, `RelativeTimeFormat`, all present in Chromium 79). Durations come from catalogue plurals (UX §7.6). | 0 KB | | date-fns, dayjs |

### 3.1 i18n catalogues
- `packages/ui/i18n/en.ts` exports an object of **messages as functions or strings**:
  ```ts
  // illustration
  export const en = {
    'player.busy.title': 'This account is already in use',
    'time.hours': (n: number) => plural(n, { one: `${n} hour`, other: `${n} hours` }),
  } as const;
  export type Messages = typeof en;
  ```
- **`fr.ts` ships in v0.1** (OD-02: English and French UI in v0.1). It's declared as `satisfies Messages`, so a missing key or a wrong argument fails the type check. `plural()` uses `Intl.PluralRules`, which gives CLDR plural categories, including French. The language follows the device, with an override in Settings.
- **Arabic UI** (with right-to-left layout) comes Later. The CSS and the focus engine are ready for it today (logical properties, prev/next by writing direction).
- **Pseudo-locale** (US-61 AC1): `packages/ui/src/i18n/pseudo.ts` (`UI-03`, #38; it runs in the browser, so it isn't a `tools/` script) wraps the English catalogue, adding accents and padding text by 35 %. It's selectable with `?lang=pseudo` in test-mode builds; the production build drops it.
- **Formats:** English uses the `en-GB` `Intl` tag, for UX §7.6's day-before-month dates ("Tue 8 Dec"); `lang` stays `en` (TL, `UI-03`, #38).
- Each locale is a separate lazy chunk. Only the active one loads.
- **Revisit** (switch to Lingui) if a human translator or a PO-file workflow appears.

### 3.2 Styling rules
- `styles/tokens.css` holds every UX token (UX §2) as custom properties. `data-ui="tv|touch|desktop"` overrides them. TV mode sets the root font size to `100vw / 120` (UX-2). The root attributes the stylesheets read (`data-ui`, `dir`, `data-input`, `data-key-repeat`) are listed in architecture §3.4.10.
- One `*.module.css` per component. Class names are camelCase; the one exception is the focus engine's `is-focused` (`FOCUS_CLASS`), matched in `focus-ring.css` under a scoped `stylelint-disable selector-class-pattern` with its reason (TL, `UI-02a`, #35). No `!important`. No raw colours outside `tokens.css` (Stylelint `color-no-hex` outside the tokens file).
- Only `transform` and `opacity` animate. `will-change` goes on scroll containers only (UX §2.9).
- **CSP:** no `style="…"` attributes in HTML. Preact sets styles through the CSSOM (`element.style`), which `style-src 'self'` doesn't block. So the CSP from architecture §7.3 stays **without `'unsafe-inline'`**. Any CSP violation fails E2E and the self-test. UNVERIFIED on webOS 6; part of GA-6.

### 3.3 Mixed-direction text and Arabic (OD-01, `I18N-05`, `I18N-06`)
- Provider text (category names, titles, plots) is rendered with `dir="auto"` on its own element, so a name like "French Movies | أفلام فرنسية" lays out correctly inside an English or French UI. Text is stored in Unicode NFC.
- **Fonts:** one bundled family for Latin and Arabic from `UI-13a` on (OD-22; UX §2.4 says how it is cut, preloaded and loaded by `unicode-range`), the system fonts until then and for the letters it lacks. The files are committed with their licence text; the build only copies and hashes them. The CSP's `font-src 'self'` and the immutable cache of `/r/<buildId>/` already cover them. The licence text stays in the repository and out of the build, because it holds addresses that `SEC-08` refuses in `dist/`; About names the font, its version, its copyright and its licence (`tools/licences.ts`, which lists npm packages only today).
- The classifier's rules (`core/domain/language/rules.ts`) and the normaliser (`core/domain/text/normalise.ts`) are data plus pure functions, tested with **placeholder** names only (fixtures never copy a real provider's category list; ADR-0001).

---

## 4. Playback and platforms

### 4.1 Web engines

| Engine | Library | Where it's used (capability table, data) | Loaded | Notes |
|---|---|---|---|---|
| `html5` | Native `<video src>` | LG browser (live HLS and files; formats UNVERIFIED until G0-1), iPhone (HLS, MP4), the CHiQ launcher's WebView, desktop files | Always (it's tiny) | Follows the provider's 302 with no CORS needed. One reused `<video>` element (D8). Tracks: `textTracks` everywhere; `audioTracks` on Safari, and on Chromium only where the engine exposes it (UNVERIFIED on webOS 6 and the CHiQ WebView, GA-10). |
| `hlsjs` | **hls.js 1.7**, the **full ESM** build (`hls.mjs`) with the transmuxer worker **served from our origin** (`workerPath`) | Desktop Chromium and Firefox live HLS; the CHiQ launcher if its WebView lacks native HLS. **Only if G0-4 confirms CORS on the stream chain.** | Lazy chunk, about 185 KB gz plus the worker | The full build rather than `light`, because `light` drops alternate audio and subtitles (US-44, OD-01). Tracks through `audioTracks` / `subtitleTracks`. Pinned to the version tested at Gate 0 (AR16). The G0a probe vendors the same version with `enableWorker: false`. |
| `mpegts` | mpegts.js | Not planned | — | Its worker is created from a `blob:` URL (UNVERIFIED), which would need `worker-src blob:`. Decide in its own ADR if ever needed. |
| External | — | iPhone → VLC; Android → an intent (from the browser, or by the app's bridge); desktop → copy link | — | §4.4 |

**Track preferences** (ADR-0019 §6) are applied by the `PlaybackController` through each engine's track API after load. The **engine contract tests** (architecture §8.3) run every engine against the mock provider server (§6.4), which counts connections and serves a stream with two audio tracks and a subtitle track.

### 4.2 The Android app (TV, phone, tablet)
(rewritten 2026-12-25, `AND-01`) **[ADR-0021](adr/0021-android-app.md) holds the technique.** The `DIST-07` launcher and the Capacitor APK that this section described were never built.
- **One Gradle project, `apps/android`,** plain Kotlin: the app's page (`dist/android`, §1.5 B12) served from the APK at an `http` address of its own, a transparent WebView, Media3 under it.
- **The bridge** is `SalonNative`, by `addWebMessageListener`. Its contract is TypeScript (`core/ports/native.ts`), its samples a JSON file that both sides test (`packages/test-fixtures/salon-native/`).
- **Built in GitHub Actions** as an unsigned APK (OD-02 D-3), **signed on the laptop** with `apksigner` (`INF-4a`; a user-space JDK, no sudo). The keystore has two offline copies kept by the owner (`INF-4b`).
- **Sound:** AC-3, E-AC-3 and DTS only where the device decodes them. No FFmpeg.

### 4.3 LG webOS
- **v0.1:** the web build in the LG browser. Nothing to install. **The G0a go criteria decide it** (ADR-0009): live HLS and MP4 through the 302, Back without leaving the page, a 2,000-item category scrolls and a 5,000-item category parses without a reload, IndexedDB survives a power-off, ≤ 3 presses from the TV's Home.
- **If the LG browser fails** any of the first four criteria: a thin packaged app that opens the hosted origin comes forward (OD-02 D-9), with `@webos-tools/cli`, `appinfo.json` (`disableBackHistoryAPI: true`), LG's **webOSTV.js** bundled locally for `webOS.platformBack()`, and the Developer Mode keep-alive. UNVERIFIED: that a webOS packaged app can load a remote `http://` origin and keep its IndexedDB between launches.
- **Later `.ipk`** bundling the web build: the same tools. UNVERIFIED: that a classic worker and IndexedDB work under the packaged app's `file://` origin; first check of that spike.
- **Simulator:** the LG webOS TV Simulator runs web apps with the TV's Chromium version, but its video and audio behaviour differs from real TVs. Useful for layout and keys only. Optional; UNVERIFIED on Linux Mint.

### 4.4 iPhone (Safari Home Screen app)
- **Native HLS** through `html5` for live and MP4. No MSE library is shipped to the iPhone, following Apple's own recommendation to prefer native HLS (research TL;DR 9). Safari exposes `audioTracks` and `textTracks`, so track preferences work here when the stream carries tracks.
- **Home Screen app** at the tailnet origin (`http://salon.<tailnet>.ts.net/`, Tailscale always on, OD-02 D-15):
  - `manifest.webmanifest` (`display: standalone`)
  - `apple-touch-icon` (180×180, the app's own icon)
  - `viewport-fit=cover` with `env(safe-area-inset-*)`
  - no service worker (ADR-0013)
- **VLC handoff:** `vlc-x-callback://x-callback-url/stream?url=<percent-encoded URL>`, with `vlc://<url>` as the fallback. The scheme comes from VideoLAN forum and developer posts, not an official reference: UNVERIFIED, checked at G0-3.
- In v0.1 the iPhone comes after both TVs (OD-03).

### 4.5 Desktop
Any recent browser: `html5` for files, hls.js for live (if CORS allows), copy link otherwise. Firefox 145+ plays MKV (research §3.4). G0a records whether desktop Chrome and Edge show an HTTPS interstitial on our origins (ADR-0018).

---

## 5. Home server stack

### 5.0 Step A and v0.1: Caddy only
- **Caddy 2.11** from Caddy's **official apt repository** (Debian's package lags behind), installed in Step A on CT 110 (infrastructure §3).
- Two sites (ADR-0010): **production** on port 80 and **staging** on port 8080, each for the LAN address and the tailnet name. Caddy **listens on all addresses**; exposure is controlled by the guest firewall, nftables and the tailnet policy (CTO C-4).
- **Step A:** the production site also serves the hand-written G0a probe at `/probe/` with its own CSP, and its result beacon `/probe/r` (204, JSON access log). See architecture §7.3 and the probe's `README.md`.
- `/api/*` answers 404 on both sites until v0.2. No Node, no companion, nothing else to patch.

### 5.1 Companion runtime, v0.2 (ADR-0016)

| Concern | Choice | Why |
|---|---|---|
| Runtime | **Node 26 LTS from NodeSource's apt repository**, one major (CTO C-6) | Same TypeScript and the same `@salon/core` as the client (ADR-0002); updates through apt with the rest of the CT |
| HTTP framework | **Fastify 5** | Built-in body limits per route; built-in pino logging with **`redact`** paths; `trustProxy` limited to `127.0.0.1`, so Caddy's `X-Forwarded-For` feeds the address allowlist; encapsulated plugins that map one-to-one onto companion modules (`/api/v1/<module>`); official `@fastify/rate-limit`; `inject()` for tests without a socket |
| Validation | **Valibot schemas from `@salon/core/schemas`** through a small `setValidatorCompiler` adapter | The same schema checks the handoff envelope on the phone and on the server |
| Index builds | **`worker_threads`** worker with `resourceLimits` (ADR-0011 §1) | The API (handoff polls, search) stays responsive; an out-of-memory build fails alone, and a list that would need too much is refused before it is parsed (ADR-0011, AM-37) |
| Logging | pino → stdout → journald (7 days) | Route templates only, no bodies, no query strings (architecture §6.7) |
| Outbound requests (index builds) | Node's built-in `node:http` and `node:https` behind the **outbound guard** (architecture §7.2), plus `core/sources/xtream` with `role: 'server'` | No extra HTTP client. The guard's own `lookup` makes the address it checked the one connected to, which the built-in `fetch` can't do without a dependency (amended 2026-12-23, `CMP-03a`; was `fetch`) |

**Alternatives.** **Hono 4** is smaller and built on Web standards, but rate limiting, redacting logs and the per-route body limits would be third-party or our own code. **Go** was rejected by ADR-0002.

### 5.2 Build and deployment artefact (v0.2)
- **Rolldown** bundles `server/companion/src/main.ts` **together with the workspace code** (`@salon/core`) into `dist/companion/server.mjs` (amended 2026-12-21, CMP-01: the name `salon-activate` expects; was `dist/companion.mjs`), plus the index build's worker as a bundle of its own, `dist/companion/index-worker.mjs` (`CMP-03a`), and the film database's, `tmdb-worker.mjs` (`CMP-06`). Third-party runtime dependencies (`fastify`, `@fastify/rate-limit`, `pino`) stay **external** and are installed into the release folder with `pnpm deploy --filter @salon/companion --prod`. In `package.json`, `@salon/core` is a **dev** dependency, so `pnpm deploy` doesn't copy TypeScript source into `node_modules`.
- **Development:** `node --watch server/companion/src/main.ts`, using Node 26's stable type stripping. This is why the codebase uses erasable syntax only and explicit `.ts` extensions. Workspace packages reached through pnpm symlinks need no extra flag (checked by CMP-01 on Node 26.13.1), so `tsx` isn't installed. The screens that need `/api/*` run with `pnpm companion:dev` (`server/companion/README.md`).
- **Node on CT 110:** NodeSource's `node_26.x` apt repository, installed when v0.2 starts (infrastructure owns the exact steps). The companion's `engines` field rejects any other major. No tarball under `/opt`.

### 5.3 Process management and reverse proxy (v0.2)
- **systemd** for everything: no PM2, no Docker (ADR-0010). A **templated unit `salon-companion@.service`** with the instances `prod` (127.0.0.1:8787) and `staging` (127.0.0.1:8788). Each sets:
  - an unprivileged user, `NoNewPrivileges=yes`
  - `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `StateDirectory=salon/%i`
  - **`MemoryMax` and `--max-old-space-size` from the ADR-0011 budget table** (not repeated here), `LimitCORE=0`
  - `Restart=on-failure`, `RestartSec=2`
  - its own env file; `SALON_QA_SINK=1` only in the staging one (infrastructure §3.9)
- **Caddy** sketch:
  ```caddyfile
  # illustration only; infrastructure §3.4 and §3.9 write the real file
  {
    auto_https off
    admin off
  }
  http://<lan-address>:80, http://salon.<tailnet>.ts.net:80 {          # production
    @api path /api/*
    reverse_proxy @api 127.0.0.1:8787                                     # v0.2; 404 before
    handle_path /r/* { root * /srv/salon/web/releases; file_server { precompressed gzip } }
    root * /srv/salon/web/current
    file_server { precompressed gzip }
    header { Content-Security-Policy "..."  Referrer-Policy no-referrer  X-Content-Type-Options nosniff }
  }
  http://<lan-address>:8080, http://salon.<tailnet>.ts.net:8080 {      # staging
    # same as above, with /api/* → 127.0.0.1:8788 and root /srv/salon/web/staging
  }
  ```
  Listing exact host names as site addresses also implements the `Host` allowlist from ADR-0010 at the edge. The companion checks the host again. No `flush_interval -1`: the handoff uses 2-second polling (ADR-0012).

### 5.4 Later additions, kept minimal
- **Sync database:** **`node:sqlite`**, built into Node 26 (release candidate, no flag, no native compile in the LXC). WAL mode, migrations as numbered `.sql` files applied at start-up. Fallback: better-sqlite3. No ORM: about 10 prepared statements.
- **Relay** (CT 111 `salon-media`): **jellyfin-ffmpeg**, the Debian package with Intel's media driver included:
  - **VAAPI** on the UHD 630 (`/dev/dri/renderD128`) for H.264 encoding when needed (not QSV; infrastructure R-7)
  - mostly **remuxes** (`-c copy`) into HLS fMP4 segments on **tmpfs**; HEVC is kept as `hvc1` for the iPhone; AC-3 is transcoded to AAC on the CPU

  A small **Node 26 + Fastify** control service in the same LXC spawns one ffmpeg per session and enforces one upstream stream per account. It's managed by systemd.
- **APK builds:** GitHub Actions (OD-02 D-3).

### 5.5 Deliberately not used
Docker or Podman, Kubernetes, PM2, nginx, PostgreSQL, Redis, a message broker, an ORM, a DI container, circuit-breaker libraries. Each one adds something to operate for one household, without a requirement that needs it (architecture §1.2, "Team and scale").

---

## 6. Testing strategy

### 6.1 Layers

| Level | Tool | Environment | What it covers | When |
|---|---|---|---|---|
| Unit | Vitest 5 | **Node** | `core/domain` (including the content-language classifier and its rules, and the Arabic normaliser), `core/search`, `core/sources` (fixtures), `core/data`, `core/app` (`PlaybackController` with a fake engine and fake clock, track selection), `core/rpc`, schemas | Pre-push (affected), every PR |
| Unit (DOM) | Vitest 5 | **happy-dom** | `packages/focus` (focus tree, index grids, free-form zones, RTL, Back chain), input normaliser with key-map profiles, screen models | Same |
| Component | Vitest + `@testing-library/preact` | happy-dom | Views: rendering states, accessible names, no literal text, virtual windows ≤ 1,500 elements, `dir="auto"` on provider text | Every PR |
| Browser adapter | Vitest **browser mode** (`@vitest/browser-playwright`, Chromium) | Real Chromium | `platform-web`: idb `Db` adapter, migrations against fixture databases (architecture §5.7), the worker runtime, `html5` and `hlsjs` engine contract tests (including tracks). No worker/in-process parity suite unless G0a makes a profile use `'main'` (ADR-0008 §5). | Every PR |
| API contract | Vitest | Node | `SourceProvider` **conformance suite** for each source (including the size guard); companion routes through Fastify `inject()` (v0.2); shared Valibot schemas on both sides | Every PR |
| End to end | Playwright | `tv-chromium` + mock provider (+ companion from v0.2) | **Per PR: the P1 journeys and the TV-only behaviour (Back, focus, zap)**, keys only | Every PR |
| End to end, full | Playwright | Chromium, Firefox, WebKit projects | Every journey per project: TV, touch (phone), keyboard (desktop) | Nightly, release |
| Performance | Playwright + CDP CPU throttling ×6 | Chromium | PRD §5.1 timings, the 30-minute memory growth limit (US-56 AC3), DOM element counts. A regression opens an issue reviewed at the next milestone exit. | Nightly, release |
| Accessibility | `@axe-core/playwright` | Chromium, WebKit | No serious or critical violations on key screens | Nightly, release |
| Old engine | **Chromium 79 self-test** (§6.6) | Chromium 79 Linux build | Boot, worker + IndexedDB, focus moves, a category from the mock provider | Nightly, release |
| Companion memory (v0.2) | Node benchmark (§6.8) | CI runner | The ADR-0011 budget table | Nightly; PRs touching `server/companion`, `core/search`, `core/domain/text`, `core/sources` |
| Devices | Manual checklist (PRD E7, UX §9) + scripted Android emulator smoke test | LG, CHiQ, iPhone, desktop | Everything that emulation can't prove | Every release |

### 6.2 Vitest setup
- One root `vitest.config.ts` with `test.projects`: `core` (node), `focus-ui` (happy-dom), `platform-web` (browser mode, Chromium), `server` (node, v0.2), `tools` (node).
- Fake timers for the scheduler, `PlaybackController` and TTLs. An injected `Clock` port (architecture §3.4.7) so tests never sleep.
- **Coverage** with `@vitest/coverage-v8`, thresholds per project (§6.7).
- **A test file that hangs ends the run by itself** (`CHORE-FLAKE-17`): Vitest's limits are timers in the page or the worker, so a loop without an end stops them too. `tools/hang-guard.ts`, a reporter, names a file that says nothing for 2 minutes, or for 30 s more than the longest limit of its tests when that is longer (or that lets 6 browser tests in a row run out of time), says where its page's code is, and closes the page.

### 6.3 Provider fixtures and contract tests
```mermaid
flowchart LR
  rec["tools/record-fixtures<br/>(laptop, QA account from env vars,<br/>never committed)"] --> raw[("raw/ (gitignored)")]
  raw --> anon["tools/anonymise-fixtures<br/>host → provider.example:8080, user/pass → USER/PASS,<br/>names → 'Example Title 0001', icons → placeholder URLs,<br/>lists truncated, quirks kept"]
  anon --> scan["SEC-08 scanner<br/>(also runs on fixtures)"]
  scan --> fx[("packages/test-fixtures/xtream/&lt;scenario&gt;/*.json")]
  fx --> ft["FixtureTransport<br/>(implements HttpTransport)"]
  fx --> mock["Mock provider server"]
  ft --> conf["SourceProvider conformance suite<br/>+ one test per quirk (US-55 AC6)"]
```
- **Recording** runs on the developer's laptop with the QA account's credentials from environment variables (OD-02 D-8; the private file never enters the repo or chat). Raw output goes into a gitignored folder. Only anonymised output is committed, and the SEC-08 scanner checks it (ADR-0001, PRD S1).
- **Hand-written quirk fixtures:**
  - numbers sent as strings, `[]` sent instead of `{}`, base64 EPG text, duplicate fields
  - an HTML page instead of JSON
  - `episodes` as an array and as an object
  - a broken item in the middle of a list
- **Content-language fixtures** (ADR-0019): a hand-written category list with **placeholder** names that exercise every rule kind: `FR | Example Films`, `EN | Example Series`, a bilingual `Example Movies | أفلام مثال`, `Example Series [مترجم]`, `Example Drama English Sub`, `Example Cartoons [مدبلج]`, a live `Example Country تونس`, an unmarked `Example Kids`. Each has its expected tags. Arabic normaliser fixtures cover every mapping in ADR-0019 §7.
- **`FixtureTransport`** implements the `HttpTransport` port, so source and repository tests need **no network interception**.
- **Why not MSW:** all provider I/O goes through our own `HttpTransport` port, so a fake transport is simpler and faster than intercepting `fetch`. MSW also can't serve `<video>` requests or 302 chains reliably. The only adapter that calls `fetch` directly (`FetchTransport`) is tested against the mock server.

### 6.4 Mock provider server (`packages/test-fixtures/mock-provider`)
A small Node HTTP app on a loopback address only (`pnpm mock:provider` starts it on `127.0.0.1:8899`; tests start it on a free port with `startMockProvider()`) that serves:
- `player_api.php` with every action, from the fixtures and the generated catalogue. A **scenario** selects expired, banned, slow (configurable delay), 5xx, HTML instead of JSON, 429 with `Retry-After`, or **huge** (a category above every profile's `maxCategoryBytes`, to test `CATEGORY_TOO_LARGE`). It is chosen in process (`use()`), through the control API (`POST /__mock/use`), with `--scenario` on the command line, or with `?scenario=` on one request. The app can't carry `?scenario=` (`CORE-04a`'s URL clean-up drops queries), so E2E uses the control API or `--scenario` (`QA-02`, #33).
- `/live|movie|series/USER/PASS/<id>.<ext>` → **302** to `/play/<token>/<id>.<ext>` with a **fresh token on every request**. Range requests return 206.
- **The single-connection rule:** a second concurrent stream for the same account is refused, with a configurable behaviour (403, 503, a hung connection, or allowed; tuned after G0-5/GA-7). The server also counts open and total stream connections, so tests can assert "`release()` means no further request" (architecture §8.3).
- **Settings** (`configure()`, or the same JSON to `POST /__mock/config`; `GET /__mock/state` and `POST /__mock/reset` too): `cors` (`on`, `off`, or `api-only` with the stream chain closed, for both branches of G0-4), `exposeRetryAfter` (off), `secondStream` (`refuse-403`, `refuse-503`, `hang`, `allow`), `maxConnections` (1), `holdMs` (0), `tokenTtlMs` (0 = never), `redirectHost` (`same`, or `other` for a cross-origin stream as on the panels measured), `liveWindow` (3) and `chunkedApi` (off; when on, `player_api.php` answers in chunks without `Content-Length`, as a panel that streams its output would, so the fetch transport's streamed byte counter is its only byte guard; `CORE-04d`, #47). `counters()` and `GET /__mock/state` also count `apiRequests`, `unfilteredLists` (item lists asked without `category_id`) and `preflights` (CORS `OPTIONS` requests on the panel and stream routes, the control API's left out; the fetch transport sends simple requests, so its tests expect 0, #47). The control API answers any origin and validates its input.
- **Several accounts** (`QA-02b`, #26; ADR-0020): **one instance per account, each on its own loopback port**, so each account is another provider with its own catalogue, connections and state.
  - `pnpm mock:provider --accounts a,b,c` starts them on `--port`, +1 and +2 (8899 to 8901 by default) with the placeholder accounts `USER`/`PASS`, `USER2`/`PASS2` and `USER3`/`PASS3`. `--catalogue <standard|a|b|c>` starts one mock with that catalogue. In tests: `startMockAccounts(['a', 'b', 'c'])`.
  - The catalogues `a`, `b` and `c` overlap on purpose (the same channel, film or series under other names, languages, years and containers), and `MOCK_CASES` names each case with its matching level (ADR-0020 §2.3).
  - Settings of one account, through `configure()` or `POST /__mock/config` on its port: `busy` (off; every new stream is refused while the account check says Active, so the app reads `ACCOUNT_BUSY`), `accountState` (`active`, `expired`, `disabled`, `banned`), `failStreams` (`[]`; the stream IDs that fail) and `failStatus` (404; 400 to 599), `hevcStreams` (`[]`; the film IDs that get an HEVC file, whose picture a browser without a decoder leaves out). The counter `failedStreams` counts those failures; connection refusals stay in `streamRefusals`.
  - The [mock's README](../packages/test-fixtures/mock-provider/README.md) has the full tables and a browser check, step by step.
- **Synthetic media:** 10-second test patterns (`testsrc` with a frame counter, sine tones) as MP4, MKV, live MPEG-TS and HLS, including an **HLS stream with two audio renditions (fr, ar) and an Arabic WebVTT subtitle track**, and an MP4 and an MKV with two audio tracks (fre, ara), for track-preference tests, and an MP4 whose picture is HEVC (`CORE-20`). Generated by `tools/make-test-media/make-test-media.sh` (ffmpeg 6.1; a re-run gives the same bytes) and committed (about 1.2 MB in total). No third-party content.
- **The generated catalogue** (`QA-04`): 71,234 films, 8,573 series, a 2,000-channel and a 5,000-film category, with placeholder names that mix Latin and Arabic script. Used by the performance runs and the companion memory benchmark (§6.8).

### 6.5 End-to-end tests with Playwright
- **Projects:**

  | Project | Browser and viewport | Mode | Input | Runs |
  |---|---|---|---|---|
  | `tv-chromium` | Chromium, 1920×1080, `?ui=tv&profile=lg-webos-browser` | TV | Keys only | **PR** (specs tagged `@p1` and `@tv`), nightly (all) |
  | `tv-chromium-720` | Chromium, 1280×720 | TV | Keys only (scaling, UX-2) | Nightly |
  | `desktop-firefox` | Firefox, 1366×768 | Desktop | Keyboard as D-pad + mouse | Nightly |
  | `iphone-webkit` | WebKit, iPhone device profile | Touch | Taps and swipes | Nightly |
- **Per-PR scope (CTO M-4):** one spec per **P1 journey** (add an account, choose content languages, watch live and zap, watch a film and resume, replace an expired account; plus, from v0.2, receive an account from the phone and search) and per **TV-only behaviour** (Back through the trap and its consumers, focus in grids and free-form zones, zap coalescing). Every other acceptance criterion is proven at component or unit level.
- **Remote helper** (`e2e/helpers/remote.ts`): `remote.press('down' | 'ok' | 'back' | 'playPause', { hold?: ms })`. Arrows and Enter use `keyboard.press`. **LG Back (`keyCode 461`)** is sent through a CDP session with `Input.dispatchKeyEvent({ windowsVirtualKeyCode: 461 })` in Chromium, so the real key path including `kc:461` is tested. UNVERIFIED until it's tried (GT-4); the fallback is a test-only hook on the `InputSource`.
- **Keys only, enforced:** an ESLint `no-restricted-properties` rule bans `.click()`, `.hover()`, `.tap()` and `.dblclick()` in `e2e/tv/**`.
- **Network assertion** (US-58 AC1): every test records requests and fails on any host other than the app, the mock provider and the mock image host.
- **CSP assertion:** every test fails on a `securitypolicyviolation` event.
- **Performance runs:** CPU throttling ×6 through CDP. Timings come from the app's own perf log (DIAG-10), exposed only in **test-mode builds** through `import.meta.env`. The SEC-08 scan runs on the **production-mode** build, which has no test hooks.
- **Where they run:** E2E needs Playwright's Firefox and WebKit system libraries, which need sudo, so the full suite runs **in CI**. On the laptop, `tv-chromium` alone is the quick local check (UNVERIFIED: whether the bundled Chromium runs there without extra libraries).

### 6.6 Old-engine, device and Gate 0 tests
- **Chromium 79 self-test** (`tools/smoke-old-chromium/`):
  1. Downloads a **Chromium 79 Linux x64 snapshot** once into `~/.cache/salon/`.
  2. Starts it headless with `--remote-debugging-port`.
  3. Drives it with **raw CDP over Node 26's built-in `WebSocket`** (about 80 lines; no Playwright or Puppeteer, whose protocol versions don't promise to support a 2019 browser).
  4. Loads a test-mode build with `?selftest=1`.
  5. Sends real key events with `Input.dispatchKeyEvent`, polls `Runtime.evaluate('window.__salonSelfTest')` for the results, and collects console errors and CSP violations.

  It checks: boot to Home, worker + IndexedDB round trip, opening a 2,000-item category from the mock provider, 20 focus moves under 100 ms each, and Back through the history trap. UNVERIFIED: that the snapshot binary runs on Linux Mint 22.3 and in CI (GT-1).
- **Android emulator smoke test** (`tools/smoke-android.sh`), for the `DIST-07` launcher:
  1. `adb` installs the launcher APK and points it at `http://10.0.2.2:4173/` (the host's loopback, so no firewall change).
  2. It drives the app with `adb shell input keyevent KEYCODE_DPAD_*` / `KEYCODE_BACK`.
  3. It takes screenshots with `adb exec-out screencap -p`.

  The laptop's emulator runs Android 13; an Android TV system image would be closer to the CHiQ (UNVERIFIED which image is installed).
- **Gate 0 is split in two** (CTO M-1):
  - **G0a, Step A, no toolchain:** a **hand-written** probe page (`tools/gate0-probe/`: `index.html`, `probe.css`, `probe.js`, `probe-worker.js`, a vendored hls.js with its licence; plus the laptop-only `decode-reports.mjs`, `dev-serve.mjs` and `README.md`, which are never deployed; no build step) served at `/probe/` from CT 110's production site. It covers the GA and G0 checks that don't need our build, reports through the `/probe/r` beacon, and clears its own storage at the end. It runs under the strict probe CSP (no inline scripts or styles, hls.js with `enableWorker: false`).
  - **G0b, in M1, with the real build:** GT-2 and GT-5, and the **walking skeleton** exit criterion: the production-mode build boots on both TVs, survives a 2,000-item category, and plays one MP4 through the real route. G0b also decides Preact 11 (ADR-0014).

### 6.7 Coverage targets (V8, lines / branches; CI fails below)

| Area | Lines | Branches | Notes |
|---|---|---|---|
| `core/domain` (incl. the content-language classifier), `core/search`, `core/sources` | 90 % | 85 % | Pure logic and every quirk |
| `core/data`, `core/app` (incl. `PlaybackController`, track selection, `RouteSelector`, failure classifier), `core/rpc` | 85 % | 80 % | State machines are table-tested |
| `packages/focus` | 90 % | 85 % | PRD E7 |
| `packages/ui` screen models | 75 % | 70 % | |
| `packages/ui` views | Not gated | — | Covered by component and E2E tests |
| `platform-web` adapters | 70 % | 60 % | Browser mode |
| `server/companion` (v0.2) | 85 % | 80 % | Guards: 100 % of the rules have a test |
| `tools/` (SEC-08, budgets, licences) | 80 % | 70 % | Gate tools must not fail silently |

Coverage is a floor, not a goal. Every bug fix comes with a test that reproduces it.

### 6.8 Companion memory benchmark (v0.2; ADR-0011 §6, CTO M-2)
- `pnpm build && pnpm companion:memory` (`server/companion/bench/index-memory.ts`, `QA-15`) starts the real companion (bundled, with the production unit's Node flags) against the mock provider serving the **generated** `QA-04` catalogue (about 34 MB of JSON with the live channels).
- It measures idle RSS, triggers one index build (in its `worker_threads` worker), samples RSS every 50 ms, then starts a fresh process that searches five accounts' indexes a hundred times, in French, English and Arabic, asks them for the first and the last page of five smart categories (`US-64`), and then uses as many indexes as it keeps in memory (`CMP-03b`). Last, it builds again while the five accounts are asked both. All of it goes over the API, as a device does it. `--large-account` takes a catalogue with the sizes of the largest account measured instead.
- **It fails** when any value goes above its limit in ADR-0011: the budget table (idle, build peak, resident indexes, reload time; the numbers live only there), and in its decision 2 the 200 ms (P95) of a search, the 100 ms (P95) of a smart category's page, and the 50 KB of an answer.
- It runs in `companion-memory.yml`: on pull requests by path, every night, and by hand. It is not a required check: a path filter would leave every other pull request waiting for it.
- It exists **before** the search UI is built (start of v0.2). `CMP-04` on CT 110 later only confirms the numbers with the real catalogue.

---

## 7. Repository and engineering standards

### 7.1 Folder tree
```
<repo root>/                    GitHub: public repository "salon" (OD-12); local checkout folder: familytv/
├─ AGENTS.md                    non-negotiables, precedence rule, lanes, commands (CTO M-9, FND-10)
├─ package.json                 root: private, scripts, devEngines (Node 26), packageManager (pnpm 12, exact in toolchain-lock.md)
├─ pnpm-workspace.yaml          packages, catalog, supply-chain policy (§1.2)
├─ pnpm-lock.yaml
├─ tsconfig.base.json
├─ .browserslistrc              chrome >= 79, ios_saf >= 16, … (§1.5 B1)
├─ eslint.config.js · prettier.config.js · stylelint.config.js
├─ .dependency-cruiser.cjs · knip.json · .escheckrc · .escheckrc.android · cliff.toml
├─ vitest.config.ts             test.projects (§6.2)
├─ .github/workflows/           ci.yml (PR), nightly.yml, release.yml, launcher.yml (unsigned DIST-07 APK)
├─ packages/
│  ├─ core/                     @salon/core: framework-free; lib ES2020, no DOM
│  │  └─ src/ domain/ (incl. language/, text/) search/ ports/ sources/xtream/ data/ app/ capabilities/ rpc/ schemas/ worker/
│  ├─ focus/                    @salon/focus: input normaliser, key maps glue, focus engine
│  ├─ ui/                       @salon/ui
│  │  └─ src/ shell/ (router, nav stack, overlays)  components/  virtual/  features/<id>/{module.ts,model.ts,view.tsx,*.module.css}
│  │         i18n/{en.ts,fr.ts,plural.ts,pseudo.ts}  styles/{tokens.css,base.css}  icons/ (self-drawn sprite)
│  ├─ platform-web/             @salon/platform-web: html5 + hls.js engines, idb Db, SecretStore, lifecycle, device detection, external players
│  ├─ test-fixtures/            @salon/test-fixtures: xtream/<scenario>/, language/, media/, mock-provider/, generate-catalogue/, salon-native/ (the fake Android app)   (never bundled)
│  ├─ platform-android/         [AND-03] the page's half of the Android app
│  └─ platform-webos/           [Later]
├─ apps/
│  ├─ web/                      @salon/web: index.html, src/main.ts (composition root), src/data-worker.ts, src/android/ (the app's own, B12), vite.config.ts, vite.android.config.ts, public/
│  ├─ android/                  [AND-02] the Android app (ADR-0021): Kotlin, Gradle wrapper
│  └─ webos/                    [Later, or earlier per D-9] appinfo.json, packaging script
├─ server/
│  ├─ companion/                [v0.2] @salon/companion: src/{main.ts,app.ts,guards/,modules/{health,capabilities,handoff,search-index,qa}}, bench/, rolldown.config.ts
│  └─ relay/                    [Later] @salon/relay
├─ e2e/                         @salon/e2e: tv/, touch/, desktop/, perf/, helpers/{remote.ts,network.ts}, playwright.config.ts
├─ tools/                       @salon/tools: sec08-scan, check-budgets, check-licences, precompress, targets,
│                               record-fixtures, anonymise-fixtures, make-test-media/,
│                               smoke-old-chromium/, smoke-android.sh, eslint-rules/, git-hooks/pre-push,
│                               check-pr-title, gate0-probe/ (hand-written, no build, no workspace imports)
├─ infra/                       caddy/, systemd/, nftables/, lxc/, scripts/ (infrastructure §3.7)
└─ docs/                        00–09 docs, adr/, decisions-log.md, toolchain-lock.md, briefs/
```

### 7.2 Package naming and exports
- The scope is `@salon/`. Every package is `"private": true`, and none is published. Package names match their folders.
- `exports` lists the **public surface** only: `@salon/core` exposes `./domain`, `./search`, `./ports`, `./sources/xtream`, `./data`, `./app`, `./capabilities`, `./rpc`, `./schemas` and `./worker`. Deep imports outside `exports` fail to resolve, and dependency-cruiser checks the rest.
- Each folder has an `index.ts` that re-exports its public API. Nothing outside the folder imports from deeper inside it.

### 7.3 Coding standards
| Topic | Rule |
|---|---|
| Files | `kebab-case.ts` / `.tsx`. One main concept per file. Tests sit next to the code as `*.test.ts`; E2E specs are `*.spec.ts`. |
| Names | Types, interfaces and components in `PascalCase`. Functions and variables in `camelCase`. Module-level primitive constants in `UPPER_SNAKE`. Error codes as `UPPER_SNAKE` string unions (architecture §6.1). i18n keys in `dot.case` (`player.busy.title`). CSS Module classes in `camelCase`. |
| Exports | Named exports only. Default exports only where a tool requires them (config files). |
| Types | No `any` (lint error). `unknown` at every boundary, parsed with Valibot or a source adapter. `as` casts only right after validation, with a comment. No non-null `!` outside tests. Branded IDs (`AccountId`, `ItemKey`) are never built from raw strings outside their factory functions. |
| Errors | Only `AppError` (code + op) crosses a layer. Adapters turn every foreign error into one. Never throw strings. Never show raw messages to the user (architecture §6.1). |
| Async | Every I/O function takes an `AbortSignal`. No floating promises (`no-floating-promises`). Timers go through the `Clock` port. |
| Logging | Only through the `Logger` port, which always redacts. No `console` in `src/`. Never log URLs from `PlaybackSource`. |
| UI | Views are dumb: no service calls, no I/O. Every interactive element has a role and an accessible name. No literal text. No layout reads (`getBoundingClientRect`, `offset*`) in key handlers; free-form focus zones measure only in their layout hook (ADR-0006). Provider text gets `dir="auto"`. |
| CSS | Tokens only, logical longhands only, `transform`/`opacity` animations only, no `!important`, no inline style strings in HTML (§1.6, §3.2) |
| Comments | Explain *why*, not *what*. TSDoc on every port and public service method. Link the story ID where a rule comes from a PRD acceptance criterion (`// US-47 AC2`). |
| Dependencies | A new **runtime** dependency in the web build needs the tech lead's approval: size impact, the B6 budget, licence, maintenance, and the 14-day rule. A new **port** needs an ADR (architecture §1.2). |

### 7.4 Branches, PRs and the agent workflow
- **PR titles follow Conventional Commits**, checked in CI by `tools/check-pr-title` (a short regex script; no commitlint):
  - **types:** `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `revert`
  - **scopes:** package names (`core`, `focus`, `ui`, `platform-android`, `platform-web`, `web`, `launcher`, `companion`, `fixtures`, `e2e`, `tools`, `infra`, `docs`, `deps`)
  - breaking changes are marked with `!`; the PR body links the story (`Refs: US-20`)
- **Trunk-based branching:**
  - `main` is always deployable.
  - Short-lived branches (≤ 2 days) are named `<type>/<story>-<slug>`, for example `feat/us-20-zapping`.
  - Pull requests are **squash-merged**, so the PR title becomes the commit message.
  - No long-lived release branches. A hotfix branches from the release tag only if `main` holds unreleasable work.
- **One local hook:** `tools/git-hooks/pre-push` first runs `SEC-08` on what the push would publish: every commit that the remote doesn't have yet, of every ref, with its files, message and author (`CHORE-SEC-22`). Then it runs `pnpm verify:fast` (format check, lint, types, dependency-cruiser, affected unit tests, `SEC-08` on fixtures and, since OD-12, on every tracked file). With `SALON_BUILD_BOX=1`, `verify:fast` runs on the build container; when every slot there is taken, only `SEC-08` (its two scans) and Prettier on the changed files run, on the laptop, and the pull request's CI checks the rest ([06 §1.8](06-infrastructure.md)). It's enabled once with `git config core.hooksPath tools/git-hooks` (`pnpm setup:hooks`). No lefthook.
- **Agent workflow for each work item** (CTO M-9):
  1. The item has a **brief** (`docs/briefs/<ID>.md`, at most two pages: goal, acceptance criteria copied in, exact contracts and types, the doc sections that apply, files and lane, test plan, budgets, privacy notes). Agents also read `AGENTS.md`.
  2. L items with design judgment (`US-11a` focus engine, `UI-04` virtualiser, `PLY-01a`, `CMP-03a`) start with a **design PR**: interface plus tests, no implementation, reviewed by the tech lead.
  3. One agent per branch. Implement the change with its tests. Run `pnpm verify` until it's green.
  4. Open a PR using the checklist template: budgets, SEC-08, "ADR needed?", "port changed?", screenshots or traces for UI changes.
  5. **A different agent reviews** it. Merge.

  Agents never push to `main` directly; branch protection on the GitHub repository enforces this.

### 7.5 Versioning, releases and upgrades
- **One SemVer version for the product**, in the root `package.json`: `0.1.0` for v0.1, `0.2.0` for v0.2. Pre-releases (`0.1.0-rc.N`) go to the staging channel. Internal packages stay at `0.0.0` and are never published.
- **`buildId` = `YYYYMMDD-HHMM-<git short sha>`** (UTC build time), for example `20261215-1930-3f2a9c1` (CTO C-5, ADR-0009). The product version travels in `version.json`, not in the path. A release build refuses a dirty working tree.
- **Independent version numbers, each with its own meaning:**
  - the companion `apiVersion`, carried in the path (`/api/v1`)
  - the `salon-library` `schemaVersion`
  - the export file `schemaVersion` (v0.2)
  - the `dataVersion` of the capability table, the key maps and the content-language rules

  All of them are shown in Diagnostics.
- **Release** (`pnpm release`):
  1. The full gate suite runs (PR, nightly and release gates).
  2. **git-cliff** computes the next version from the squash-merged PR titles and writes `CHANGELOG.md`. This is the only place git-cliff runs.
  3. The commit is tagged `vX.Y.Z` and a **production-mode** build is made (recommended: by CI, downloaded with `gh run download`, so the tested artefact is the deployed one; infrastructure §5.2 decides).
  4. `salon-activate --channel staging <buildId>`; device checks on staging with the QA account.
  5. **Promote:** `salon-activate --channel prod <buildId>` (same `buildId`, nothing rebuilt).
- **Dependency upgrades:**
  - Once a month, an agent re-resolves versions with the [`toolchain-lock.md`](toolchain-lock.md) rule (newest release at least 14 days old), reads the changelogs, updates the lock file and upgrades in one PR per area (toolchain, runtime, test). The tech lead signs off the lock file.
  - A security fix may bypass the age rule through `minimumReleaseAgeExclude`, with the reason in the PR.
  - hls.js changes only after a device re-check (AR16).

### 7.6 Continuous integration and quality gates
```mermaid
flowchart LR
  subgraph Local["Laptop"]
    pp["pre-push: SEC-08 on what is pushed,<br/>then pnpm verify:fast<br/>format, lint, types, depcruise,<br/>affected unit tests, SEC-08<br/>(build container busy: SEC-08, Prettier)"]
  end
  subgraph PR["GitHub Actions on each pull request"]
    v["pnpm verify:<br/>format, lint, types, depcruise,<br/>unit + component + browser-mode tests"] --> b["build web (+ companion from v0.2)"]
    b --> g["budgets, es-check chrome 79 / ios_saf 16, SEC-08"]
    g --> e["E2E tv-chromium:<br/>P1 journeys + Back, focus, zap"]
    t["PR-title check"]
  end
  subgraph Night["Nightly"]
    n["knip, pnpm audit, licences, axe,<br/>Chromium 79 self-test, perf ×6,<br/>full E2E projects, memory benchmark (v0.2)"]
  end
  subgraph Rel["Release"]
    r["all of the above + device checklist + git-cliff"]
  end
  Local --> PR --> Night --> Rel
```

| # | Gate | Tool | Pass criterion | Pre-push | PR | Nightly | Release |
|---|---|---|---|---|---|---|---|
| G1 | Format | Prettier | Clean | ✓ | ✓ | | ✓ |
| G2 | TS lint | ESLint (typed) + the four safety rules | 0 errors | ✓ | ✓ | | ✓ |
| G3 | CSS lint | Stylelint + unsupported-features check | 0 errors | ✓ | ✓ | | ✓ |
| G4 | Architecture | dependency-cruiser | 0 violations | ✓ | ✓ | | ✓ |
| G5 | Types | TypeScript 6 `tsc --noEmit` per package | 0 errors | ✓ | ✓ | | ✓ |
| G6 | Tests + coverage | Vitest projects | All pass; §6.7 thresholds | affected | ✓ all | | ✓ |
| G7 | Unused code | knip | 0 findings | | | ✓ | ✓ |
| G8 | Build | Vite 8 (+ Rolldown from v0.2) | Succeeds with no warnings (top-level await = error). Rolldown's advice about slow plugins is off (`checks.bundlerTimings`): it comes from a loaded machine, not from the code | | ✓ | | ✓ |
| G9 | Size budgets | `tools/check-budgets` | PRD §5.1 limits, gzip (B6) | | ✓ | | ✓ |
| G10 | Platform floor | es-check `--checkBrowser --checkFeatures`; `tools/check-css-floor` (§1.6 CSS 4) | 0 findings on `dist/**` | | ✓ | | ✓ |
| G11 | Content-free (SEC-08) | `tools/sec08-scan` on the production-mode build output and the fixtures; since OD-12 also `pnpm sec08:repo`, the privacy check of every tracked file (no LAN or tailnet addresses, tailnet names, home-folder paths or e-mail addresses), and in the pre-push hook the same rules on every commit that is pushed (§7.4) | 0 findings | fixtures, repo | ✓ | | ✓ |
| G12 | Licences | `tools/check-licences` (`pnpm licenses list --prod --json` against an allowlist) | Only MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0 in shipped code; MPL-2.0 and CC-BY-4.0 allowed in dev tools; **GPL/LGPL/AGPL never in the web build** (PRD S8) | | | ✓ | ✓ |
| G13 | Vulnerabilities | `pnpm audit --prod --audit-level high` | 0 high or critical, or a waiver with an expiry date in `audit-waivers.json` | | | ✓ | ✓ |
| G14 | End to end | Playwright | PR: `tv-chromium` `@p1` and `@tv` specs. Nightly and release: every project. One retry allowed; a flaky test gets a ticket. | | ✓ (scoped) | ✓ | ✓ |
| G15 | Performance | Playwright + CDP | PRD §5.1 timings and memory at ×6 throttling; a regression opens an issue for the next milestone exit | | | ✓ | ✓ |
| G16 | Old engine | Chromium 79 self-test | All checks green | | | ✓ | ✓ |
| G17 | Accessibility | axe | 0 serious or critical | | | ✓ | ✓ |
| G18 | PR title | `tools/check-pr-title` | Conventional Commits format | | ✓ | | |
| G19 | Devices | Manual checklist (PRD E7, UX §9) + Android emulator smoke test | Signed off in the release notes | | | | ✓ |
| G20 | Companion memory (v0.2) | §6.8 benchmark | ADR-0011 budget table | | ✓ (paths) | ✓ | ✓ |
| G21 | Changelog | git-cliff | Version and `CHANGELOG.md` written | | | | ✓ |

**Where CI runs:** the **public GitHub repository `salon` with GitHub Actions** (OD-12). OD-02 D-3 chose a private repository; OD-12 made it public because the free plan's Actions minutes for private repositories ran out, while GitHub's standard runners cost no minutes on a public one. The history before the switch stays in the private `salon-archive`. Hosted runners install Playwright's system dependencies, build the unsigned launcher APK, and keep load off the slow laptop and the M920q. The repo is content-free by design (ADR-0001) and holds no household details (OD-12; `pnpm sec08:repo` checks every tracked file), so nothing sensitive is uploaded. CI holds no secret, and GitHub asks for approval before it runs workflows on pull requests from outside contributors (OD-12). **Nothing is deployed from CI:** deploys stay on the LAN, run from the laptop by the unprivileged deploy user (ADR-0001 §3, OD-02 D-16).

---

## 8. Dependency risk register

| Dependency | Status on 2026-12-07 | Risk | Mitigation |
|---|---|---|---|
| **Preact 10** | 10.29.8 (2026-08-01); the 11.x line is active | 10.x fixes slow down as 11 matures | Pin 10; G0b decides 11; the move is one PR following the upgrade guide |
| **TypeScript 6** | 6.0.3 (2026-04-16); TS 7 has no API until 7.1 | Slower type checks than TS 7 | Accepted at this size; revisit TS 7 when typescript-eslint supports it |
| **typescript-eslint** | 8.74.0, supports TS `< 6.1` | A TS 6.1 release would need a matching typescript-eslint | Upgrade both together in the monthly pass |
| **Vite 8 / Rolldown / Oxc** | Vite 8.0 on 2026-03-12; 8.3.8 pinned | Oxc lowering gaps (private methods, some regex features) | Lint ban + es-check on the output (§1.6). Stay on the minor version tested at G0b for TV builds. |
| **pnpm 12** | Rust rewrite, 12.0 on 2026-08-26; 12.23.0 pinned | A young rewrite; the `minimumReleaseAge` name and unit are UNVERIFIED | `FND-02` checks; fallback is pnpm 11 (still maintained) by changing `packageManager` |
| **hls.js** | 1.7.4 (2026-10-28), active, Apache-2.0 | Large lazy chunk; behaviour changes between versions on old engines (AR16) | Pinned and re-tested on devices before any upgrade; lazy only |
| **idb** | 8.0.4 (2026-10-06); small, stable API; ISC | Low release cadence by design | Small enough (about 300 lines) to vendor if it's ever abandoned |
| **Valibot** | 1.5.0 pinned (1.6.0 on 2026-12-04), active, MIT | API churn across minor versions | Schemas live in one folder (`core/schemas`); Zod 4 is the alternative |
| **lean-qr** | 2.7.4 (2026-09-07), one maintainer, MIT | Bus factor | Swap for uqr behind a 1-function wrapper |
| **lucide-static** | ISC | None | **Not used:** the icons are self-drawn (`UI-02a`) |
| **Fastify 5** (v0.2) | 5.12.8 (2026-11-02); OpenJS Foundation; 6.0 in alpha | A major upgrade (6.x) Later | Pin 5.x; the companion is small (about 12 routes) |
| **NodeSource apt** (v0.2) | Node 26.x line | apt moves Node within the major outside our 14-day rule | LTS line only; the deploy log records the version; the companion's `engines` rejects other majors |
| **`node:sqlite`** (Later) | Release candidate in Node 26 | API could still change | Wrapped in a 1-file repository; fallback better-sqlite3 |
| **Capacitor 9** (Later) | 9.0.0 on 2026-11-30 | Very new; minSdk 26 | Resolved when the work starts; Capacitor 8 (minSdk 24) as fallback |
| **Media3 + Jellyfin FFmpeg decoder** (Later) | Decoder is **GPL-3.0** and lags Media3 | Version skew; licence | Optional; PO approval; pin Media3 to the decoder's version or build the extension ourselves |
| **jellyfin-ffmpeg** (Later) | GPL-3.0 | Licence (server only, not distributed: fine) | Runs only in `salon-media`; never bundled |
| **`@webos-tools/cli`** (Later, or per D-9) | LG, 33 dependencies | Heavy dev dependency | Installed only in the `apps/webos` workspace |
| **mpegts.js** | One main maintainer | Bus factor; `blob:` worker | Not planned |
| **eslint-plugin-jsx-a11y** | Last release 2024-10; peer ESLint ≤ 9 | Stale | **Not used**; axe nightly |
| **Comlink** | Last release 2024-11 | Stale releases | **Not used** (in-house RPC) |
| **MiniSearch** | Last release 2025-09 | Slow cadence | Reserve only |
| **BBC lrud** | Repository archived | Dead | **Not used** |
| **Lightning CSS** | MPL-2.0 | File-level copyleft | Build tool only; nothing of it ships |
| **axe-core, eslint-plugin-no-unsanitized** | MPL-2.0 | Same | Dev only |
| **caniuse-lite** | CC-BY-4.0 | Attribution | Dev only (browserslist data) |

**Licence policy** (enforced by G12):
- Code shipped to devices may only be MIT, ISC, BSD-2/3-Clause, Apache-2.0, 0BSD, BlueOak-1.0.0 or CC0.
- Apache-2.0 notices appear in **About → Licences** (`SET-05`), generated at build time from `pnpm licenses list`.
- GPL code never enters the web build. In an APK it needs explicit PO approval (PRD S8).

---

## 9. Owner answers, Gate 0 checks and handover

### 9.1 Questions for the owner: answered on 2026-12-07
| # | Question | Answer |
|---|---|---|
| Q-T1 | Private GitHub repository with GitHub Actions? | **Yes**: private repository `salon` (OD-02 D-3). **Public since OD-12** (the private history is in `salon-archive`). CI also builds the unsigned launcher APK. |
| Q-T2 | Which Android version is the CHiQ on? | **Detected by the G0a probe** (user agent, WebView version; D-7). It matters only for a later Capacitor APK (minSdk 26); the v0.1 launcher needs Android 7.0+. |
| Q-T3 | User-space tools on the laptop (pnpm, Node 26, Playwright's Chromium, a Chromium 79 snapshot)? | Node 26 and `gh` are already there (OD-05). The rest goes in user space, plus a user-space JDK when the launcher is first signed (D-2). |
| Q-T4 | A build LXC on the M920q? | **Not needed** (D-3): GitHub Actions builds APKs. |

### 9.2 Tooling checks for Gate 0
G0a needs no toolchain; these checks belong to M0 and G0b.

| ID | Check | When | If it fails |
|---|---|---|---|
| GT-1 | The Chromium 79 snapshot runs headless on the laptop and in CI, and accepts CDP `Input.dispatchKeyEvent` | M0 | Run the self-test on the TV only, through the walking skeleton |
| GT-2 | The production-mode build (Preact 10, classic worker, idb, CSP without `'unsafe-inline'`) boots on the **LG browser** and the **CHiQ launcher** (extends GA-1, GA-2, GA-6) | G0b | GA-2: legacy plugin for that profile. Styles: allow `'unsafe-inline'` for styles only. |
| GT-3 | hls.js plays live HLS on desktop Chromium and in the CHiQ launcher through the provider's 302: first with `enableWorker: false` in the G0a probe, then with the self-hosted worker in G0b (extends G0-4) | G0a, G0b | Copy link / native HLS (data change) |
| GT-4 | Playwright's CDP key path delivers `keyCode 461` to the page | M0 | Test-only `InputSource` hook |
| GT-5 | Measure the first-download size and Home time to interactive with the real toolchain on the LG browser | G0b | Trim the shell; move Home rows to lazy chunks; consider Preact 11 only if size is the problem |

### 9.3 Handover to the implementation plan
Suggested order (OD-03). Each step ends with green gates.
1. **Step A:** CT 110 bootstrap with Caddy (production and staging sites); the **hand-written G0a probe** (`tools/gate0-probe/`) at `/probe/`; `GZ-03` provider probes from the laptop with the QA account; the G0a go/no-go on the LG browser and the CHiQ launcher route.
2. **M0-lite toolchain:** root configuration, the workspace with the `toolchain-lock.md` versions, the per-PR gates, `tools/` gates (SEC-08, budgets, es-check, precompress), the pre-push hook, CI on GitHub. An empty app passes every per-PR gate. `AGENTS.md` and the first briefs.
3. **`@salon/core` foundations:** domain (including the content-language classifier and the Arabic normaliser), schemas, ports, `ReadableStore`, RPC, `XtreamSource` with fixtures and the conformance suite. `CORE-01` contracts are frozen after the G0a go/no-go.
4. **Data worker + `CatalogueRepository` + idb adapter** (browser-mode tests), with the huge-category guard.
5. **`@salon/focus` + shell** (router, navigation stack, history trap) + virtualiser, each starting with a design PR, with E2E key navigation on a fixture catalogue.
6. **Walking skeleton (G0b):** the production-mode build boots on both TVs, survives a 2,000-item category and plays one MP4.
7. **v0.1 features** in the OD-03 order: both TVs first (production as soon as they pass), then the iPhone.
8. **The companion:** its skeleton and the handoff in round 14 (OD-16); then, in v0.2, the memory benchmark that gates the index builder, search and the paged category endpoint.

---

## Appendix A: Verification log (2026-12-07)
| Fact | Source |
|---|---|
| Exact versions, release dates and peer ranges in `toolchain-lock.md` | npm registry (`npm view <package> time --json`, `npm view <package>@<version> peerDependencies engines`), queried 2026-12-07 |
| Preact 10.29.8 size (4,852 + 1,561 B gzip) | `gzip -9` of `dist/preact.module.js` and `hooks/dist/hooks.module.js` from the npm tarball, 2026-12-07 |
| Node.js 26.13.1 (2026-11-10, security) and 26.14.0 (2026-11-30); LTS since 2026-10-28; EOL 2029-04-30 | [nodejs.org/dist/index.json](https://nodejs.org/dist/index.json), [nodejs/Release](https://github.com/nodejs/Release) |
| Caddy 2.11.9 (2026-11-05) | GitHub releases API |
| TypeScript 7.0: no API; TypeScript 6.0.3 is the newest 6.x | [Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7.0/), npm registry |
| Vite 8: Oxc transform, default target `baseline-widely-available` (Chrome 111), ESM dynamic import still required (Chrome ≥ 64), `worker.format` default `iife`, Lightning CSS minify default | [vite.dev build options](https://vite.dev/config/build-options), [building for production](https://vite.dev/guide/build), [worker options](https://vite.dev/config/worker-options) |
| Oxc lowering list (no private methods listed; regex → `RegExp` constructor) | [oxc.rs lowering](https://oxc.rs/docs/guide/usage/transformer/lowering) |
| Module workers shipped in Chrome 80 | [web.dev: module workers](https://web.dev/articles/module-workers) |
| Preact 11 browser support (Chrome ≥ 71) and breaking changes | [Preact v11 upgrade guide](https://preactjs.com/guide/v11/upgrade-guide/) |
| Runtime sizes (Preact 11, React, Solid, idb, Comlink, lean-qr, hls.js, mpegts.js, lrud-spatial) | `gzip -9` of files fetched from unpkg.com; whole-package figures from bundlephobia.com |
| Norigin is React hooks + geometry; `-core` 4.2.1 is framework-agnostic | [Norigin Spatial Navigation](https://github.com/NoriginMedia/Norigin-Spatial-Navigation), npm metadata |
| lrud-spatial uses DOM geometry; old `bbc/lrud` archived | [bbc/lrud-spatial](https://github.com/bbc/lrud-spatial), GitHub API |
| hls.js compatibility, builds, `workerPath`, `enableWorker`, ES level | [hls.js README](https://github.com/video-dev/hls.js/blob/master/README.md) |
| Capacitor 9 requirements (minSdk 26, compileSdk 37, AGP 9.4.1, Gradle 9.8.2, Node 24+) | [Capacitor: updating to 9.0](https://capacitorjs.com/docs/updating/9-0) |
| `security-crypto` deprecated | [AndroidX security releases](https://developer.android.com/jetpack/androidx/releases/security) |
| pnpm 12: Rust rewrite, native binary, `allowBuilds`, `strictDepBuilds`, `minimumReleaseAge` (default 1440 min), `trustPolicy` | [What's different in pnpm 12](https://pnpm.io/blog/whats-different-in-pnpm-12), [build settings](https://pnpm.io/settings/build), [resolution settings](https://pnpm.io/settings/dependency-resolution) |
| `node:sqlite` release candidate; type stripping stable | [Node 26 sqlite](https://nodejs.org/docs/latest-v26.x/api/sqlite.html), [Node 26 TypeScript](https://nodejs.org/docs/latest-v26.x/api/typescript.html) |
| Lightning CSS lowers logical properties to `:dir()` | [Lightning CSS transpilation](https://lightningcss.dev/transpilation.html) |
| es-check `--checkBrowser --checkFeatures` | [es-check](https://github.com/yowainwright/es-check) |
| Tailwind 4 needs Chrome 111 / Safari 16.4 / Firefox 128 | [Tailwind compatibility](https://tailwindcss.com/docs/compatibility) |
| Brotli advertised only over HTTPS | [Chromium intent to ship](https://groups.google.com/a/chromium.org/d/msg/blink-dev/JufzX024oy0/LWEC-FJ7AwAJ), [firt.dev](https://firt.dev/brotli-https/) |
| webOS TV Simulator limits | [LG webOS TV Simulator](https://webostv.developer.lge.com/develop/tools/simulator-introduction) |
| VLC iOS `vlc-x-callback` scheme | [VideoLAN developer list](https://mailman.videolan.org/pipermail/vlc-devel/2014-October/099830.html), [VideoLAN forum](https://forum.videolan.org/viewtopic.php?p=537616) |

## Appendix B: Architecture §10.1 constraints → where they're met
| Constraint | Met by |
|---|---|
| 1. UI runtime ≤ about 20 KB, external stores, lazy screens | Preact 10, 6.3 KB measured (§2.1); `useStore` (§2.3); lazy routes (B7) |
| 2. ES2019-level output for `chrome 79` / `ios_saf 16`; CSS checked at build time | Targets B1; four-layer enforcement (§1.6) |
| 3. No secure-context APIs, linted | `salon/no-secure-context-api` (§1.7) |
| 4. Small typed RPC; small IndexedDB wrapper | In-house RPC; idb behind `Db` (§3) |
| 5. One test runner for Node and DOM; key-driven E2E; mock provider | Vitest projects (§6.2); Playwright remote helper (§6.5); mock provider (§6.4) |
| 6. Node LTS (v0.2) with a small framework offering schema validation; Caddy | Node 26 from NodeSource + Fastify 5 + Valibot; Caddy 2.11 (§5) |
| 7. Lint: boundaries, no `innerHTML`, no literal UI strings, logical CSS, compatibility | dependency-cruiser, no-unsanitized, `salon/no-jsx-literal-text`, Stylelint logical rules, eslint-plugin-compat (§1.6–§1.7) |
| 8. Size budgets, SEC-08, `/r/<buildId>/`, gzip precompression, `version.json` | B4–B6, G9, G11 |
| 9. hls.js pinned; lazy QR; i18n with plurals; a store primitive | hls.js 1.7 (§4.1); lean-qr (§3); typed catalogues + `Intl.PluralRules` (§3.1); `ReadableStore` (§3) |
| 10. Content languages identical on device and server | `core/domain/language` + `core/domain/text/normalise` (§3, §3.3; ADR-0019) |
