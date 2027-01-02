# ADR-0014: Preact is the UI runtime (Preact 10; Preact 11 only if G0b needs it)

- **Status:** Accepted (2026-12-07)
- **Related:** architecture §3.5, §10.1 (1); PRD §5.1 (150 KB first download, 100 ms focus); ADR-0002, ADR-0006, ADR-0013, ADR-0015, ADR-0017; tech stack §2; [`toolchain-lock.md`](../toolchain-lock.md); CTO M-5

## Context
- The first JavaScript download must stay at **≤ 150 KB compressed**. That includes the shell, Home, the focus system and the Xtream adapter (in the data worker).
- Architecture §10.1 asks for a UI runtime of about **20 KB or less** that binds to external `get + subscribe` stores and supports lazy screens.
- The oldest engine is **Chromium 79** (ADR-0013).
- The hot path is a key press, which must cost ≤ 100 ms on a weak TV.
- The team prefers conservative versions: the newest release that is at least 14 days old, on a mature major (CTO M-5, OD-03).

Measured with `gzip -9` of the published files:

| Runtime | Size | Measured |
|---|---|---|
| **Preact 10.29.8** (2026-08-01) | 4,852 B core + 1,561 B hooks (about 6.3 KB) | 2026-12-07 |
| Preact 11.3.0 (11.0.0 on 2026-09-30) | 4.9 KB core + 1.5 KB hooks | 2026-12-07 |
| React 19.3.1 | 4.5 KB `react` + 107.9 KB `react-dom/client` as published, unminified (about 55–60 KB after minification, estimate) | 2026-12-07 |
| Solid 2.0.5 | 11.9 KB + 21.5 KB as unminified files. Its major version is 3 weeks old. | 2026-12-07 |

Preact 10 runs on browsers far older than Chromium 79. Preact 11 officially supports Chrome ≥ 71. The two are the same size for our purposes.

## Decision
1. **Preact 10** (the exact pin is in [`toolchain-lock.md`](../toolchain-lock.md), 10.29.8 on 2026-12-07) with `preact/hooks`. No `preact/compat`, and no `@preact/signals` for now.
2. **Preact 11 only if G0b proves it's needed**: a measured size gain that matters for the 150 KB budget, or a bug or performance problem on the TVs that 11 fixes. Moving is a one-PR upgrade that follows Preact's 11.x upgrade guide.
3. JSX goes through Vite 8's Oxc transform (`jsxImportSource: "preact"`), with `@preact/preset-vite` for hot reload in development.
4. Services and **screen models stay framework-free** (`ReadableStore`, plain classes). Views bind to them with a small `useStore` hook. No view imports a service, source or storage module (dependency-cruiser).
5. **Focus moves never re-render components.** The focus engine toggles a class and writes one `transform` (ADR-0006). High-frequency values (player position, countdowns) live in leaf components.

## Consequences
- **Positive:**
  - The runtime is about 6 KB, leaving about 70 KB of headroom in the first download (tech stack §2.2).
  - A mature major with years of releases behind it.
  - It's a familiar component model for any developer agent.
  - Testing goes through `@testing-library/preact`, which supports Preact 10.
  - No extra JSX compiler in production builds.
- **Negative:**
  - Preact 10 will eventually stop receiving fixes once 11 is established; the upgrade is planned, not urgent.
  - Libraries built only for React need `compat`, which we avoid on purpose.
  - Virtual-DOM diffing costs more than fine-grained updates. That's mitigated by the rules in decisions 4–5 and by keeping windows under 1,500 elements.
- **Follow-up:**
  - G0b (GT-2) boots the production build on the LG browser and the CHiQ launcher.
  - Revisit signals or Solid only if a profile shows render cost as the bottleneck.

## Alternatives considered
- **Preact 11 now:** rejected as the default (CTO M-5). It was 9 weeks old at planning time, its newest release was 2 days old, and it brings no measured gain.
- **React 19:** too large for the budget (architecture §10.1).
- **Solid 2:** attractive fine-grained model, but a 3-week-old major with a Babel-based JSX compiler. Revisit Later.
- **Svelte 5:** its compiler model pulls logic into components.
- **No framework (hand-written DOM):** smallest, but slower to build and to maintain across about 20 screens. Rejected.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. **Preact 10** replaces Preact 11 as the default; 11 only if G0b proves it's needed. Preact 10.29.8 measured. The exact version lives in `toolchain-lock.md`. | CTO M-5; OD-03 |
| 2027-01-02 | The component tests draw with Preact's own `render` in happy-dom; `@testing-library/preact` was never installed and leaves the catalog. | `toolchain-lock.md` |
