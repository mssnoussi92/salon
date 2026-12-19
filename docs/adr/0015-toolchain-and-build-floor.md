# ADR-0015: Toolchain and build floor

- **Status:** Accepted (2026-12-07)
- **Related:** ADR-0002 (monorepo), ADR-0009 (delivery, `/r/<buildId>/`), ADR-0010 (Caddy), ADR-0013 (Chromium 79, no secure context); architecture §1.3, §10.1 (2, 3, 7, 8); PRD §5.1, E8, S8; tech stack §1, §6, §7; [`toolchain-lock.md`](../toolchain-lock.md); CTO C-2, M-4, M-5

## Context
- The client must run on **Chromium 79** (webOS 6) and **iOS 16 Safari**, over plain HTTP, with no secure context.
- The laptop is slow and has no sudo; builds are command-line only. It has Node 26.14 in user space and `gh` (OD-05).
- The team is AI agents plus one owner, building for one household. The toolchain must protect the hard constraints, and nothing more (CTO M-4).
- Facts verified on 2026-12-07:
  - **Vite 8** lowers syntax with **Oxc**, and its default target is Chrome 111. Vite still needs only Chrome ≥ 64 for its ES module output.
  - **Module workers** need Chrome **80**.
  - Oxc doesn't list **private-method** lowering.
  - **Lightning CSS** falls back to `:dir()` (Chrome 120) for logical properties.
  - **TypeScript 7** has no programmatic API, and typescript-eslint (8.74.0) supports TypeScript `>=4.8.4 <6.1.0`.
  - **pnpm 12** is a native binary that blocks unreviewed install scripts.
  - Browsers advertise **Brotli only over HTTPS**.
  - Several planned pins were released days before planning (pnpm 12.26.0, Vite 8.4.1, Preact 11.3.0, typescript-eslint 8.75.0 on the planning day itself; CTO M-5).

## Decision
1. **Version policy: conservative by default** (CTO M-5).
   - Pin the **newest release that is at least 14 days old**, on the major the ADRs name. Exact pins live in [`docs/toolchain-lock.md`](../toolchain-lock.md); the tech lead signs it off and `FND-02` re-resolves it from the registry when the workspace is created.
   - pnpm enforces it with `minimumReleaseAge: 20160` (minutes; UNVERIFIED that pnpm 12 keeps this setting name and unit, `FND-02` checks). Security fixes may bypass it through `minimumReleaseAgeExclude`, with the reason in the PR.
   - **Node.js 26 LTS** everywhere it runs. On the server, Node arrives only with the companion in v0.2, from NodeSource's apt repository, one major (ADR-0016).
   - **pnpm 12 workspaces**, with exact versions and a catalog, `trustPolicy: no-downgrade`, `allowBuilds` deny by default. No Turborepo. Internal packages are consumed as TypeScript source.
2. **TypeScript 6 only** (the `typescript` package, 6.0.x; no alias, no second compiler). Shared settings: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`, explicit `.ts` import extensions. `lib: ES2020` for every package that ships to browsers; the core also has **no DOM lib**. **Revisit TypeScript 7** when typescript-eslint supports its API and that support is itself at least 14 days old.
3. **Vite 8**:
   - `build.target: ['chrome79', 'safari16', 'ios16']`, derived from `.browserslistrc`
   - **no `@vitejs/plugin-legacy`** (only if GA-2 fails)
   - the data worker is a **classic worker** (`worker.format: 'iife'`)
   - `base: '/r/<buildId>/'`, a manifest, `version.json` (with `buildId` = `YYYYMMDD-HHMM-<sha>` and `mode`, ADR-0009)
   - Lightning CSS for CSS
4. **The floor is enforced in four layers:**
   1. TS `lib`
   2. eslint-plugin-compat, the secure-context API ban and a ban on `#private` members
   3. Oxc lowering
   4. **es-check `--checkBrowser --checkFeatures` (`chrome 79, ios_saf 16`) on the built output**, dependencies included

   CSS is limited to the logical **longhands** and the features Chromium 79 supports (Stylelint plus `stylelint-no-unsupported-browser-features`). A **Chromium 79 self-test** runs nightly and before each release.
5. **Precompress gzip only, and measure budgets in gzip** (CTO C-2). `.br` files come back only with HTTPS mode (ADR-0018).
6. **Lint and format, kept to what protects us:**
   - ESLint + typescript-eslint (type-aware), eslint-plugin-compat, eslint-plugin-no-unsanitized
   - **four local safety rules**: `salon/no-secure-context-api`, `salon/no-list-all-items-on-device`, `salon/no-raw-stream-url-log`, `salon/no-jsx-literal-text`. The earlier `no-flex-gap` and `no-style-string` rules are replaced by Stylelint's compatibility checks and by failing tests on any CSP violation event.
   - Prettier, Stylelint, dependency-cruiser (architecture §3.1)
7. **Gates (CTO M-4):**
   - **Every PR:** format, lint (with the safety rules), types, dependency-cruiser, unit and component tests, build, size budgets, es-check, `SEC-08`, and **E2E for the P1 journeys and the TV-only behaviour** (Back, focus, zap).
   - **Nightly:** knip, `pnpm audit`, licences, axe, the Chromium 79 self-test, perf at ×6 CPU throttling, and (from v0.2) the companion memory benchmark (ADR-0011). A nightly regression opens an issue reviewed at the next milestone exit; it doesn't block PRs.
   - **Release:** everything above, the device checklist, and git-cliff.
8. **Hooks and workflow:**
   - **No lefthook and no commitlint.** One plain `pre-push` hook (`tools/git-hooks/pre-push`, enabled with `git config core.hooksPath tools/git-hooks`) runs `pnpm verify:fast`.
   - PR titles follow Conventional Commits, checked by a small CI script; PRs are squash-merged, so the title becomes the commit message.
   - **git-cliff runs at release only** (changelog and version).
   - `pnpm verify` is identical locally and in CI (GitHub Actions in the `salon` repository: private under OD-02 D-3, public since OD-12).

## Consequences
- **Positive:**
  - One predictable floor, checked on the actual output.
  - One TypeScript, one configuration, no alias surprises for tools.
  - Supply-chain defaults are strict, and no dependency is younger than two weeks.
  - Few tools and short PR checks on a slow laptop.
- **Negative:**
  - Type checks are slower than with TypeScript 7 (about 10 times, per Microsoft's figures). Accepted at this code size.
  - Fixes in very new releases arrive two weeks late, unless excluded as security fixes.
  - No `#private` members; a few CSS conveniences are off-limits.
  - TVs must be tested on production-mode or test-mode builds, never on the dev server.
- **Follow-up:**
  - G0b checks GT-1 to GT-5 (tech stack §9.2). G0a itself needs no toolchain (CTO M-1).
  - Revisit the targets when the G0a probe reports the LG engine version: only `.browserslistrc` changes.

## Alternatives considered
- **TypeScript 7 for type checks plus TypeScript 6 for the API (the original plan):** rejected (CTO M-4, M-5). Two compilers and an alias for a speed gain we don't need yet.
- **Newest versions by default:** rejected (CTO M-5).
- **lefthook, commitlint, nightly-perf P2 triggers and seven custom lint rules:** rejected as sized for a product team (CTO M-4).
- **Turborepo/Nx:** no benefit at this size. Revisit when `pnpm verify` takes more than 5 minutes.
- **Biome instead of ESLint + Prettier:** it lacks the compat, no-unsanitized and typed rules we need.
- **`build.target: 'es2019'`:** it would also lower class fields that Chromium 79 supports. Browser targets checked by es-check are more precise.
- **Legacy plugin by default:** a second build, core-js, and inline scripts that conflict with the CSP.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Version policy: newest release at least 14 days old (`minimumReleaseAge: 20160`, name UNVERIFIED), pins in `toolchain-lock.md`. **TypeScript 6 only.** Node on the server only from v0.2, via NodeSource. Gates reduced: per-PR, nightly and release lists; four local safety lint rules; no lefthook or commitlint; one pre-push hook; PR-title check; git-cliff at release only. gzip only confirmed. `version.json` carries `buildId` (`YYYYMMDD-HHMM-<sha>`) and `mode`. | CTO C-2, C-5, C-6, M-4, M-5; OD-02 D-3; OD-03; OD-05 |
