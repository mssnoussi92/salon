# Toolchain lock

| | |
|---|---|
| **Owner** | Tech lead (signs off every change to this file) |
| **Resolved** | 2026-12-07, from the npm registry (`npm view <package> time --json`; inside the repo use `pnpm view`, since npm refuses the `devEngines` Node pin), nodejs.org (`dist/index.json`) and the Caddy GitHub releases |
| **Cut-off** | Released **on or before 2026-11-23** (at least 14 days before the resolution date) |
| **Decided by** | ADR-0015 §1 (version policy), ADR-0014 (Preact 10), CTO review M-5, decisions log OD-03 |
| **Status** | Re-resolved and partly installed by `FND-02`/`FND-03` on 2026-12-07, the workspace creation date: every pin below is unchanged (only pnpm's "newer" column moved). Installed so far: pnpm, Node through `devEngines`, `typescript`, `@types/node`, Playwright's Chromium (§ "Laptop setup"); on 2026-12-08 `FND-04`–`FND-06` added the lint, format, test and coverage packages (and `@typescript-eslint/utils`, below) at these pins. The empty-app check waits for the build gates (`FND-07`, `FND-08`). On 2026-12-09 `CHORE-M1a` removed `lucide-static`: the icons are self-drawn (ADR-0017, AM-22; "Removed from the earlier plan" below). On 2026-12-21 `CMP-01` added `fastify`, `@fastify/rate-limit` (with pino 10.4.0 through Fastify) and `rolldown` at these pins; `tsx` wasn't needed. |

## Policy
1. **Pin the newest release that is at least 14 days old**, on the major line an ADR names. Prereleases are never used.
2. **Exact versions only** (`savePrefix: ''`), shared through the pnpm catalog in `pnpm-workspace.yaml`.
3. **pnpm enforces the age** with `minimumReleaseAge: 20160` (minutes = 14 days) in `pnpm-workspace.yaml`. **Checked in pnpm 12.23.0 on 2026-12-07 (`FND-02`):** the name is still `minimumReleaseAge` and the unit is still **minutes**. How: in a scratch project, `pnpm add pnpm@12.28.0 --lockfile-only` (published 101 minutes earlier) passed with `minimumReleaseAge: 60` and failed with `150` (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`, cut-off printed as exactly 150 minutes before the current time). The check covers transitive dependencies too; pnpm's own messages give a maximum of 43,200 minutes (30 days). A security fix may bypass it through `minimumReleaseAgeExclude`, with the reason in the PR. In an interactive terminal pnpm offers to approve a too-young version and writes it into `minimumReleaseAgeExclude`: **never accept that prompt**; an exclusion only arrives through a reviewed PR. pnpm 12 also has `minimumReleaseAgeStrict` and `minimumReleaseAgeIgnoreMissingTime`; we don't set them (their exact behaviour is UNVERIFIED).
4. **TypeScript 6 only. Preact 10 unless G0b proves Preact 11 is needed.**
5. **Upgrades** happen in the monthly upgrade PR (tech stack §7.5), using the same rule with a new cut-off. hls.js changes only after a device re-check.
6. **Server packages from apt** (Caddy now, Node from v0.2) are the exception: they follow their apt channel so unattended-upgrades can apply security fixes, and the runbook transcript records the installed version.
7. **What this file does not cover:** Later items (Capacitor, Media3, jellyfin-ffmpeg, `@webos-tools/cli`, better-sqlite3, mpegts.js). They're resolved with the same rule when their work starts.

**How a version was chosen.** For each package: take every non-prerelease version on the named major, keep those published on or before the cut-off, and pick the highest by semantic version. Then check the peer ranges of the pairs that must work together (below).

## Runtime and package manager

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| Node.js (laptop, CI) | **26.13.1** | 2026-11-10 | 26.14.0 (2026-11-30) | Newest Node 26 LTS ("Lithium") release ≥ 14 days old; a security release. `engines.node: ">=26.13.1 <27"`. The laptop's existing 26.14.0 (OD-05) satisfies the range. Scripts run on exactly 26.13.1 through `devEngines.runtime` (`onFail: "download"`): pnpm downloads it once and `pnpm-lock.yaml` records its sha256 per platform. |
| Node.js (CT 110) | NodeSource `node_26.x` apt | — | — | Installed only when the companion arrives in v0.2 (ADR-0016). apt can't apply the 14-day rule; the deploy log records the installed version. |
| pnpm | **12.23.0** | 2026-11-22 | 12.28.0 (2026-12-07) | `packageManager: "pnpm@12.23.0"`. Native binary, installed in user space. `pnpm-lock.yaml` also locks pnpm itself (`packageManagerDependencies`, with integrity). |
| Caddy (CT 110) | Caddy apt `stable` | — | — | Official Caddy apt repository, installed in Step A (runbook step 7, infrastructure §3.4) and **not pinned**: unattended-upgrades applies its security fixes (infrastructure §6.2). Step 7's transcript records the installed version (`caddy version`, `apt-cache policy caddy`); 2.11.9 (2026-11-05) was the newest release when this file was resolved. |

## Language and build

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| typescript | **6.0.3** | 2026-04-16 | — (7.0.2 is the Go compiler, not used) | TypeScript 6 only (ADR-0015 §2). Within typescript-eslint's supported range (`<6.1.0`). No alias package. |
| vite | **8.3.8** | 2026-11-11 | 8.4.1 (2026-12-02) | Vite 8 line (ADR-0015 §3) |
| @preact/preset-vite | **2.10.6** | 2026-07-18 | — | Peer `vite 8.x` ✓, `@babel/core 7.x` |
| @babel/core | **7.29.13** | 2026-11-04 | 7.29.17 (2026-12-02) | Peer of the Preact preset (development only) |
| lightningcss | 1.33.0 | 2026-07-20 | — | Comes through Vite; listed for the licence review (MPL-2.0, build tool only) |
| rolldown | **1.3.3** | 2026-11-18 | 1.4.0 (2026-12-02) | Companion bundle (v0.2). Vite uses its own pinned Rolldown internally. |
| browserslist | **4.29.6** | 2026-11-16 | — | One source of truth for the targets |
| es-check | **9.9.0** | 2026-11-14 | 9.9.1 (2026-11-30) | Floor check of the built output (per PR) |

## Lint and format

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| eslint | **10.15.0** | 2026-11-13 | 10.16.0 (2026-11-27) | |
| typescript-eslint | **8.74.0** | 2026-11-23 | 8.75.0 (2026-12-07) | Peer `typescript >=4.8.4 <6.1.0` ✓ (6.0.3), `eslint ^10` ✓ |
| @typescript-eslint/utils | **8.74.0** | 2026-11-23 | 8.75.0 (2026-12-07) | Added by `FND-05` (2026-12-08), dev only, MIT, in `@salon/tools`: typed helpers for the four `salon/*` rules (`RuleCreator`, JSX node types, parser services). Same release as `typescript-eslint`, which already depends on exactly this version, so the lockfile gains no new package. TL signed off on 2026-12-08 (PR #6 review). |
| eslint-plugin-compat | **7.0.2** | 2026-04-29 | — | Peer `eslint ^9 \|\| ^10` ✓ |
| eslint-plugin-no-unsanitized | **4.1.5** | 2026-02-19 | — | MPL-2.0, development only |
| @vitest/eslint-plugin | **1.6.28** | 2026-10-22 | — | Peer `typescript >=6.0.0` ✓ |
| eslint-config-prettier | **10.1.8** | 2025-07-18 | 10.1.9 (2026-11-27) | |
| prettier | **3.10.1** | 2026-11-12 | 3.10.2 (2026-12-03) | |
| stylelint | **18.1.0** | 2026-11-20 | 18.2.0 (2026-12-02) | |
| stylelint-config-standard | **41.1.0** | 2026-11-20 | — | Peer `stylelint ^18` ✓ |
| stylelint-plugin-logical-css | **2.1.1** | 2026-11-17 | — | Peer `stylelint ^18` ✓ |
| stylelint-no-unsupported-browser-features | **8.1.2** | 2026-09-09 | — | Also catches flexbox `gap` (replaces the `no-flex-gap` local rule) |
| dependency-cruiser | **18.9.0** | 2026-11-22 | — | Engines `node >=26` ✓ |
| knip | **6.48.0** | 2026-11-22 | 6.53.0 (2026-12-06) | Nightly only |
| git-cliff | **2.14.2** | 2026-09-18 | — | Release only |

## Shipped in the web build

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| preact (core + hooks) | **10.29.8** | 2026-08-01 | 11.3.0 (2026-12-05); if G0b moves to 11, the policy gives 11.2.0 (2026-11-06) | ADR-0014. Newest 10.x. Measured `gzip -9` on 2026-12-07: 4,852 B core + 1,561 B hooks. |
| idb | **8.0.4** | 2026-10-06 | — | Behind the `Db` port |
| valibot | **1.5.0** | 2026-09-09 | 1.6.0 (2026-12-04) | Shared schemas |
| hls.js | **1.7.4** | 2026-10-28 | — | Lazy engine. The G0a probe should vendor the same version, so the device test covers what v0.1 ships. |
| lean-qr | **2.7.4** | 2026-09-07 | — | Lazy QR code (v0.2 handoff) |

## Companion server (v0.2)

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| fastify | **5.12.8** | 2026-11-02 | — | ADR-0016 |
| @fastify/rate-limit | **11.3.0** | 2026-11-20 | — | |
| pino | 10.4.0 | 2026-10-02 | — | Comes through Fastify (`^9.14.0 \|\| ^10.1.0`) |
| @types/node | **26.6.6** | 2026-10-28 | 26.6.11 (2026-11-26) | |
| tsx | 4.23.15 | 2026-09-20 | — | Development fallback only, if Node's type stripping can't load workspace packages |

## Testing

| Package | Version | Released | Newer, not used yet | Why this one |
|---|---|---|---|---|
| vitest, @vitest/coverage-v8, @vitest/browser-playwright | **5.1.1** | 2026-11-18 | 5.1.2 (2026-11-25) | Peer `vite ^8` ✓; engines `node >=26` ✓ |
| happy-dom | **21.0.4** | 2026-10-20 | — | |
| @playwright/test, playwright | **1.65.1** | 2026-11-13 | 1.65.2 (2026-12-01) | |
| @axe-core/playwright | **4.14.0** | 2026-10-15 | 4.14.1 (2026-11-24) | Nightly; peer `playwright-core >=1` ✓ |

## CI actions (GitHub Actions)
Added by `FND-09` on 2026-12-08, with the same rule: the newest release at least 14 days old (cut-off **2026-11-24**), resolved from the GitHub releases API (`gh api repos/<owner>/<repo>/releases`). Every workflow pins the **full commit SHA** of that release's tag, with the version in a comment; an annotated tag is dereferenced to its commit. The runner image is pinned to `ubuntu-24.04` (not `ubuntu-latest`). Upgrades follow Policy 5, in the monthly upgrade PR.

| Action | Version | Released | Commit | Newer, not used yet | Why this one |
|---|---|---|---|---|---|
| actions/checkout | **v7.0.1** | 2026-07-20 | `3d3c42e5aac5ba805825da76410c181273ba90b1` | — | Every workflow; `persist-credentials: false` |
| pnpm/action-setup | **v6.1.1** | 2026-11-03 | `73e46992e05b19abd31f2f3c20e0e7370d762115` (annotated tag `9bbca1e9…`) | — | Installs pnpm from `packageManager` (pnpm 12 support since v6.1.0) and caches the store. Node comes from `devEngines.runtime`, so `actions/setup-node` isn't used. |
| actions/upload-artifact | **v7.0.2** | 2026-10-07 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | — | `release.yml`: `dist/web` as `web-<buildId>`, `dist/companion` as `companion-<buildId>` |
| actions/setup-node | not used | — | — | v7.2.0 (2026-12-02) | Listed so the next resolver knows it was left out on purpose |
| actions/cache | **v6.1.0** | 2026-06-26 | `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` | — | `android.yml`: the libraries that Gradle downloads, written by main's runs alone (`AND-02`, 2027-01-02). Not for Playwright's Chromium: 5 s with it, 9 to 13 s without, and 307 MB for each runner image (`CHORE-CI-17`, 2026-12-24). pnpm/action-setup has its own for the store |

## The Android app
Added by `AND-02` on 2026-12-26, with the same rule (cut-off **2026-12-12**; dates from the files on dl.google.com, repo1.maven.org and services.gradle.org). They are written in `apps/android/**/*.gradle.kts` and `.github/workflows/android.yml`, and used in GitHub Actions only: nothing is downloaded on the laptop. The set is the one `AND-00` built, without Compose; it goes with `compileSdk 36`. Media3 was added by `AND-04` on 2027-01-01 (cut-off **2026-12-18**).

| Tool or library | Version | Released | Why this one |
|---|---|---|---|
| Gradle | **9.9.3** | 2026-11-27 | Fetched by the workflow, its SHA-256 checked there; no wrapper in the repository |
| JDK | **17** | the runner's own | What the Android Gradle Plugin asks for |
| Android Gradle Plugin | **9.5.3** | 2026-11-25 | With `compileSdk 36`, build-tools 36.0.0 |
| Kotlin Gradle plugin | **2.5.0** | 2026-12-02 | Raises the plugin's built-in Kotlin |
| androidx.webkit | **1.18.0** | 2026-10-21 | `WebViewAssetLoader`, `addWebMessageListener` |
| androidx.activity | **1.13.0** | 2026-03-11 | 1.13.1 is too young (2026-12-18) |
| androidx.core | **1.18.0** | 2026-03-11 | Newer ones ask for SDK 37 (ADR-0021 §10) |
| androidx.media3: exoplayer, exoplayer-hls, ui | **1.11.1** | 2026-09-11 | Android's own player (ADR-0021 §4). Apache-2.0. `ui` for its subtitles only. No FFmpeg: the ready-made build is GPL-3.0 |
| Robolectric | **4.18.1** | 2026-11-18 | Unit tests; Android 14's image, 16's would need Java 21 |
| JUnit | **4.13.2** | 2021-02-13 | Unit tests |
| androidx.test runner, ext-junit | **1.7.0**, **1.3.0** | 2025-07-30 | Tests on the emulator |

**Checksums** (`AND-04`): `apps/android/gradle/verification-metadata.xml` has the SHA-256 of these and of all that they bring. Gradle refuses any other file. They were written by our own workflow at the first download, so they catch a file that changes, not one that was bad from the start. After a change of a version: `gh workflow run android.yml --ref <branch> -f checksums=true`, then the run's artifact takes the place of the file. Not covered: Robolectric's Android image, which it fetches itself.

## Removed from the earlier plan
| Package | Reason |
|---|---|
| `typescript@7.0.2` (aliased `@typescript/native`) and `@typescript/typescript6` | TypeScript 6 only (CTO M-4, M-5) |
| lefthook | One plain pre-push hook instead (ADR-0015 §8) |
| `@commitlint/cli` | PR-title check in CI instead |
| preact 11.3.0 | Preact 10 by default (ADR-0014) |
| lucide-static 1.78.0 | The 45 icons are self-drawn in `packages/ui/src/icons` (`UI-02a`, #35), so no build-time sprite tool is needed. Removed from the catalog and this file on 2026-12-09 (`CHORE-M1a`; ADR-0017, AM-22). If the sprite is ever generated from Lucide, it comes back with a new pin under Policy 1 and a TL review. |
| `@testing-library/preact` 3.2.6 | Never installed: the component tests draw with Preact's own `render` in happy-dom. Removed from the catalog and this file on 2027-01-02 (ADR-0014). |

## Tools from outside npm, run by hand
Added by `UI-13a` on 2026-12-23 (TL sign-off pending, PR review). Neither is an app dependency nor a step of the build or of CI: they remake the two committed font files (`packages/ui/src/styles/fonts/`) when the subset changes, with `tools/fonts/build-font.py`, whose head gives the command. `uvx` runs them from a cache of its own and installs nothing in the repository. The two Android rows were added by `INF-4a` on 2027-01-01, after the owner's OK (O-20): they are on the laptop only, in user space, for `scripts/android-app.sh`.

| Tool | Version | Released | Licence | Why this one |
|---|---|---|---|---|
| Android build-tools (dl.google.com, `build-tools_r36_linux.zip`) | **36.0.0** | UNVERIFIED: no date read | Android SDK licence | `zipalign`, `apksigner` 0.9 and `aapt2`; the same version as in GitHub Actions. SHA-1 `b0b6376977657e8ad9b969bacf4093601da2c6fb`, as in Google's own list; SHA-256 `5d9ac77fb6ff43d9da518a337b4fcf8f9097113df531d99ccefe80ef7ce8250b` |
| Temurin JDK, for `keytool` and `apksigner` | **17.0.21.1** | 2026-11-17 | GPL-2.0 with the Classpath exception | On the laptop, in the home folder; it signs and builds nothing |
| fonttools (PyPI) | **4.69.1** | 2026-11-25 | MIT | Cuts Rubik 2.300 into the Latin and the Arabic file. The script refuses another version: the committed bytes come from this one |
| brotli (PyPI) | **1.2.1** | 2026-10-22 | MIT | `woff2` is Brotli inside; fonttools asks for it |

## Test browsers from outside npm
Added by `GZ-04` on 2026-12-08 (TL sign-off pending, PR review). Not a package: nothing is installed into the workspace, and the binary is never committed. The 14-day rule holds trivially (a 2019 build); upgrades don't apply, since the point is to stay on the floor engine.

| Browser | Version | Released | Source | sha256 of the download | Why this one |
|---|---|---|---|---|---|
| Chromium snapshot, Linux x64 | **79.0.3945.0**, revision **706915**, commit `e4635fff7defbae0f9c29e798349f6fc0cce4b1b` | 2019-10-17 (bucket object created) | `https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/706915/chrome-linux.zip`, the official Chromium snapshot bucket; 124,023,517 bytes | `647c9f1a9be953a7bdbcb59ec52fece3ef192945a674443114572e98b56b7e59` | The engine floor (ADR-0013, AGENTS.md rule 8) for GT-1 and the nightly self-test (`QA-05`, 04 §6.6). Revision 706915 with that commit is the M79 branch point (branch 3945) according to Chromium Dash (`fetch_milestones?mstone=79`). Playwright's own old builds start later than 79, so the snapshot bucket is the source. |

- **Where:** `~/.cache/salon/chromium-79/706915/` (unpacked about 345 MB; `chrome-linux/chrome` plus a `verified-sha256` marker). `tools/smoke-old-chromium/snapshot.ts` holds the pin, downloads once, checks size and sha256 **before** unpacking (a mismatch deletes the file and stops) and unpacks with the system `unzip`.
- **How the hash was checked:** the bucket publishes no sha256. The bucket's own metadata (GCS JSON API, `storage/v1/b/chromium-browser-snapshots/o/Linux_x64%2F706915%2Fchrome-linux.zip`) gives size 124023517 and md5 `Y3mA2XakwG6QY6xAHAvVpw==`; the download on 2026-12-08 matched both, and its sha256 is the one pinned above.
- **How it runs:** headless, `--no-sandbox`, remote debugging on `127.0.0.1`, background networking off, and it only ever loads the local test page (GZ-04 results, `docs/qa/tooling-checks.md`).

## Laptop setup (`FND-02`, user space, no sudo)
Done once per machine on 2026-12-07; repeat these steps on a new one.
1. **pnpm:** download the official script, read it, then run it with the pinned version and without touching shell start-up files. It checks the npm registry signature of what it downloads and installs into `~/.local/share/pnpm`.
   ```sh
   curl -fsSL https://get.pnpm.io/install.sh -o pnpm-install.sh
   PNPM_VERSION=12.23.0 PNPM_NO_MODIFY_PATH=1 sh pnpm-install.sh
   ln -sfn ~/.local/share/pnpm/bin/pnpm ~/.local/bin/pnpm   # ~/.local/bin is already on PATH
   pnpm --version                                            # 12.23.0
   ```
2. **Node:** nothing to install. The first `pnpm install` in the repository downloads Node 26.13.1 (`devEngines.runtime`, about 63 MB) into the store and links it as `node_modules/.bin/node`, so every `pnpm run`/`pnpm exec` uses it: `pnpm exec node --version` prints `v26.13.1` even with another Node (26.14.0, or 22 from nvm) first on PATH. mise isn't needed.
3. **Playwright's Chromium** (for `QA-03` and `GZ-04`; the exact version matters because each Playwright release expects its own browser build):
   ```sh
   pnpm dlx playwright@1.65.1 install chromium   # no --with-deps: that one needs sudo
   ```
   It put Chrome for Testing 159.0.8154.6 (`chromium-1255`), its headless shell and FFmpeg into `~/.cache/ms-playwright` (about 330 MB downloaded, 76 s). Playwright warns that Linux Mint isn't officially supported and uses its Ubuntu 24.04 build; no system library is missing and `chromium.launch()` works headless. `@playwright/test` 1.65.1 (added by `QA-03`) should reuse this browser build (UNVERIFIED until then).
4. **The Chromium 79 snapshot** (`GZ-04`): nothing to do by hand. `pnpm smoke:old-chromium` downloads it on its first run (about 124 MB, 15 s on the laptop) into `~/.cache/salon/chromium-79/` and checks it against the pin above. No system library was missing on Linux Mint 22.3.

## Sign-off
- [ ] Tech lead re-checks this file after `FND-02` re-resolves it on the workspace creation date.
- [x] `FND-02` confirms the `minimumReleaseAge` setting name and unit in pnpm 12.23.0 (Policy 3).
- [ ] The M0 empty-app run (all per-PR gates green) passes with exactly these versions.
