# ADR-0017: Build vs buy for small runtime pieces

- **Status:** Accepted (2026-12-07)
- **Related:** ADR-0006 (focus), ADR-0007 (storage), ADR-0008 (worker), ADR-0011 (search), ADR-0014, ADR-0019; architecture §3.4–§3.6, §10.1 (4, 9); tech stack §2.4, §3; [`toolchain-lock.md`](../toolchain-lock.md); CTO M-4

## Context
The architecture fixed several contracts with hard requirements:
- an index-based focus tree for **virtualised** grids, with no layout reads on a key press
- a Back that can be **consumed** before navigation
- a worker RPC with `AbortSignal` and typed `AppError`s, whose in-process transport also serves unit tests
- a `ReadableStore` that runs in Node and in the worker
- typed i18n keys (English and French catalogues in v0.1)
- a content-language classifier and an Arabic-aware normaliser that run identically on devices and on the server (ADR-0019)

The first-download budget is 150 KB. Libraries for each concern were checked on 2026-12-07 (tech stack §2.4, §3).

## Decision
**Built in house:** each piece is small, carries one of our hard requirements, and is fully unit-tested.

| Piece | Size | Replaces |
|---|---|---|
| Focus engine (`packages/focus`) | ≈ 600 lines | Norigin, lrud-spatial: both use geometry and need DOM nodes |
| `VirtualGrid` / `VirtualList` with fixed sizes and recycled tiles | ≈ 300 lines | TanStack Virtual: driven by scroll and measurement |
| Hash router + navigation stack + history trap | ≈ 250 lines | preact-iso, wouter: they own the history |
| Worker RPC with an in-process transport (the in-process transport is used by unit tests, and in production only on a profile where GA-1 fails; ADR-0008 §5) | ≈ 150 lines | Comlink: no AbortSignal; last release 2024-11 |
| `ReadableStore` + `derived()` | ≈ 60 lines | Zustand, signals |
| Typed TypeScript i18n catalogues + `Intl.PluralRules` | ≈ 80 lines | i18next, intl-messageformat; Lingui kept as fallback |
| Server-state cache (`CatalogueRepository` in the worker) | Per architecture | TanStack Query |
| Content-language classifier (rules as data) and the Arabic-aware text normaliser | ≈ 250 lines + rules data | No library covers mixed Arabic/Latin provider category names; generic language detectors are large and wrong on 3-word names |
| Icon sprite (`packages/ui/src/icons`): 45 self-drawn SVG symbols in one same-origin file, used with `<use href>` | ≈ 12 KB (2.1 KB gz), no JS | lucide-static and a build-time sprite tool: not needed while the icons are self-drawn (UX §2.10). The `Icon` names stay, so the sprite could still be generated from Lucide later |

**Bought:** small, maintained, permissively licensed libraries behind our ports or wrappers. Exact versions are pinned in [`toolchain-lock.md`](../toolchain-lock.md) (newest release at least 14 days old, ADR-0015).

| Library | Line | Role |
|---|---|---|
| idb | 8.x | IndexedDB, behind `Db` |
| Valibot | 1.x | Shared schemas |
| hls.js | 1.x | Lazy engine |
| lean-qr | 2.x | Lazy QR code (v0.2 handoff) |

**Reserve swap-ins**, used only on a measured trigger:

| Swap-in | Trigger |
|---|---|
| MiniSearch | Server search P95 above 200 ms |
| Norigin `-core` | Focus engine beyond about 800 lines |
| Lingui | A translator workflow is needed |
| uqr | lean-qr is abandoned |

## Consequences
- **Positive:**
  - The first download stays at about 80 KB of 150 KB.
  - The hard requirements are met exactly.
  - Fewer supply-chain dependencies.
  - Every piece can be tested in Node or happy-dom.
  - One tested data runtime per device; no permanent worker/in-process parity suite (CTO M-4).
- **Negative:**
  - About 1,750 lines of infrastructure to own. That's mitigated by the coverage targets (90 % focus, 85 % core) and by keeping each piece behind its contract, so a library can replace it later.
- **Follow-up:** before adding any runtime dependency to the web build, the tech lead reviews size (budget gate G9), licence (G12, nightly) and maintenance (tech stack §7.3).

## Alternatives considered
- **Adopting a library for every concern:** it breaks the 150 KB budget and misses the hard requirements. Each rejection is detailed in tech stack §3.
- **Building everything, including IndexedDB, schemas and HLS:** reinventing well-solved problems. Rejected.
- **A worker RPC with an always-shipped in-process twin and parity tests on every PR:** rejected (CTO M-4).

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. The in-process RPC path is a test transport (and a per-profile fallback only if GA-1 fails); the parity gate goes. Exact versions moved to `toolchain-lock.md` (this table now names release lines). Added the content-language classifier and Arabic normaliser as in-house pieces. | CTO M-4, M-5; OD-01; ADR-0008, ADR-0019 |
| 2026-12-09 | lucide-static leaves the "Bought" table: `UI-02a` drew the 45 icons by hand, so the icon sprite moves to "Built in house". Bringing Lucide back (a generated sprite) needs a new pin under ADR-0015 §1 and a TL review. | AM-22; PR #35 (`UI-02a`); review of PR #46; `CHORE-M1a` |
