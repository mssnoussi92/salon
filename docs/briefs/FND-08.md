# FND-08: Build gates (SEC-08 scan, size budgets, es-check, gzip precompression)

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | M; M (07 §4.1 row 8) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (security, build) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #8, merged 2026-12-08) |

## 1. Goal
The build output and the fixtures are checked before anything reaches a server: nothing that looks like content, a credential or a foreign host (SEC-08), nothing above the size budgets, nothing newer than the engine floor, and gzip siblings only. One command, `pnpm build:check`, runs them all after `pnpm build`.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-08:** "Build gates: `sec08-scan`, `check-budgets` (gzip), es-check, `precompress` (gzip only, never `.br`)"
- **US-59 AC1** (`SEC-08`): "The build fails if its output contains any of these: a hostname not on the allowed list (`provider.example`, the TMDB image pattern used for resizing, licence URLs); a string that looks like a credential; an image other than the app's own icons; playlist data or sample catalogue data"
- **US-59 AC2:** "Test data uses placeholders only and is never part of the build."
- **US-57 AC2** (`PERF-12`): "The size budgets in §5.1 are checked by the build, which fails if one is exceeded."
- **04 B5:** "`tools/precompress.ts` (Node `zlib`, level 9) writes `*.gz` for JS, CSS, HTML, SVG, JSON and the manifest above 1 KB … No `.br` files"
- **04 B6:** "`tools/check-budgets.ts` reads the Vite manifest. First download = the entry chunk, its static imports, and the data worker. Lazy = each dynamic import. The build fails above the PRD §5.1 limits: 150 KB first JS, 60 KB per screen, 30 KB CSS, 50 KB of the app's own images, 400 KB first load in total."
- **04 G10, G11:** es-check `--checkBrowser --checkFeatures`, 0 findings on `dist/**`; `sec08-scan` on the production-mode build and the fixtures, 0 findings; fixtures in pre-push.
- **Check:** `pnpm build:check` passes; a test proves `sec08-scan` fails on a planted fake credential and a planted non-allowlisted host; no `.br` files.

## 3. Contracts and types
- `pnpm build` = Vite build, then `node tools/precompress.ts`. `pnpm build:check` = `check-web-build` (layout, `version.json`, `index.html` CSP rules), `es-check` (`.escheckrc`), `sec08-scan`, `check-budgets`, `precompress --check`.
- `node tools/sec08-scan.ts [all|dist|fixtures]`: exit 0 clean, 1 findings, 2 usage or no `dist/web`. A finding prints `file:line:col  rule  detail`, **never the matched text**. Rules: `host`, `private-address`, `tailnet-name`, `credential`, `secret-token`, `image`, `playlist`, `catalogue`.
- Allowlist (`ALLOWED_HOSTS`): reserved names (`*.example`, `*.invalid`, `*.test`, `localhost`, `example.com/net/org`), loopback, documentation addresses (RFC 5737), `image.tmdb.org`, W3C namespace names (exact paths), licence pages on apache.org, opensource.org and mozilla.org. Placeholders (`USER`, `PASS`, `<tailnet>`, `•••`, `${…}`) pass.
- Images (by extension, `data:image` or magic bytes): in `dist/web`, only files whose SHA-256 matches a file under `apps/web/public/` or `packages/ui/src/icons/` (none yet); in the fixtures, any image fails. `.gz` files are scanned unpacked.
- Budgets in KB of 1,000 bytes, measured on the `.gz` when one is written, else raw.

## 4. Doc sections that apply
- PRD §5.1 (budgets), US-57, US-59; 04 B5, B6, §1.6 (engine floor), §7.6 G9–G11; ADR-0001 (content-free); ADR-0015 (gzip only).

## 5. Files and lane
- **New:** `tools/{sec08-scan,check-budgets,check-web-build,precompress}.ts` (+ tests), `.escheckrc`.
- Root scripts `build:check`, `sec08:fixtures`; `verify:fast` and `verify` now run `sec08:fixtures` (04 §7.4). Root devDependency `es-check`.

## 6. Dependencies
FND-07 (this PR). es-check 9.9.0 from the catalog. No new dependency.

## 7. Test plan
- **Unit (tools project):** `sec08-scan.test.ts` plants, in both `dist/web` and the fixtures, a fake credential (Xtream path, query, URL user info, credential field, env line) and a non-allowlisted host (URL, host field, e-mail), private and tailnet addresses, token formats built at run time, images by magic bytes, `.gz`; playlist and catalogue data fail in `dist` only; 20 placeholder and ordinary-code cases pass; the CLI exits 1 and prints no secret. `precompress`, `check-budgets` (first download, lazy chunks, engine chunks, CSS, images), `check-web-build` each have tests.
- **On the real build:** `pnpm build && pnpm build:check` green; planted ES2020 syntax and built-ins in a copy of the output fail es-check.
- No E2E, no device check.

## 8. Budgets
The PRD §5.1 numbers above. Placeholder build: first JS 5.1 KB, first load 6.2 KB.

## 9. Privacy and safety notes
The scanner reports positions only, so its own output can't leak what it found. Test secrets are fake and assembled at run time so the source files stay clean. Non-negotiables enforced: 1 (content-free), 2 (no secrets), 8 (engine floor), 10 (gzip only).

## 10. Out of scope
Licences (G12), audit (G13), CI wiring (`FND-09`), the Chromium 79 self-test, the QA beacon proof (`QA-09`).

## 11. Open points
1. **Heuristics (TL):** a bare hostname is flagged only in a host-like field (`url`, `host`, `server`, `domain`, `dns`, `portal`, …), not anywhere in text, to stay usable on code; URLs and e-mail addresses are flagged anywhere. Real provider data in an unusual shape could slip through; fixtures come only from the anonymiser (QA-01).
2. **es-check targets:** `.escheckrc` uses `.browserslistrc` (Chromium 79, iOS 16 and the desktop browsers) rather than the literal "chrome 79, ios_saf 16" of 04 §7.6; the result is the same floor.
3. **hls.js exemption:** engine chunks are recognised by their manifest source (`node_modules/hls.js/`); UNVERIFIED until an engine lands.
4. **CI (`FND-09`)** should run `pnpm verify && pnpm build && pnpm build:check`.
5. Existing knip findings in `packages/test-fixtures` (QA-04) are not touched here.
