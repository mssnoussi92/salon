# ADR-0002: Monorepo with a shared, framework-free core

- **Status:** Accepted (2026-12-07)
- **Related:** PRD §5.9 E1, E2, E7, E8; architecture §3.1–§3.2; ADR-0004, ADR-0005, ADR-0009, ADR-0011, ADR-0019

## Context
The same product has to run in:
- four kinds of browser in v0.1 (LG webOS browser, iPhone Home Screen app, desktop browsers) plus the CHiQ WebView launcher
- a Capacitor WebView on Android TV (Later)
- a webOS packaged app (Later, or earlier if the LG browser fails the G0a go criteria, OD-02 D-9)

The home server (from v0.2) has to apply **exactly the same** Xtream normalisation, title cleaning, content-language classification and search matching as the devices, otherwise server results and on-device results would disagree (ADR-0011, ADR-0019). The team is a group of AI agents working on a slow laptop, with command-line builds only. We need strong module boundaries that a linter can check, and as little ceremony as possible.

## Decision
1. **One Git monorepo with workspaces** (pnpm, ADR-0015). The GitHub repository is `salon`, public since OD-12 (private under OD-02 D-3; the history before the switch is in the private `salon-archive`); the local checkout folder stays `familytv/`.
   - Packages: `packages/core`, `packages/focus`, `packages/ui`, `packages/platform-web`, `packages/test-fixtures`; `platform-android` with `AND-03`; later `platform-webos`.
   - Applications: `apps/web` (v0.1), `apps/android` (one Android app for the TV, the phone and the tablet, ADR-0021; with `AND-02`), `apps/webos` (Later).
   - Server: `server/companion` (v0.2), `server/relay` (Later).
   - Also `infra/` and `tools/` (including the hand-written G0a probe in `tools/gate0-probe/`, which has no build step and imports nothing from the workspace).
2. **TypeScript everywhere, including the server (Node LTS).** Package scope `@salon/`. The server imports `@salon/core/sources/xtream`, `@salon/core/domain` and `@salon/core/search` directly. **One exception: `apps/android` is Kotlin** (ADR-0021 §1). It holds no screen and no rule of the product; what it and the page say to each other is typed in `core/ports/native.ts`, and both languages test the same samples.
3. **`packages/core` is framework-free and platform-free.**
   - Its `tsconfig` has no `DOM` lib, and it uses no globals except standard ECMAScript.
   - It contains the domain (including the content-language classifier), ports, sources, data, app services, the stores contract and the capability data.
   - It runs unchanged on the main thread, in the data worker and in Node.
4. **Dependency rule** (enforced by dependency-cruiser):
   - domain ← sources and data ← app ← features ← ui
   - platform adapters implement ports, and only composition roots import adapters
   - the core never produces text for the user, only codes
5. **One composition root per delivery target.** A target differs from the others only in its platform adapters and its data profiles.

## Consequences
- **Positive:**
  - The search and the language classification on the server and on the device can't drift apart.
  - Native shells reuse 100 % of the features.
  - The core is unit-testable in Node, quickly, with no browser.
  - One version for everything.
- **Negative:**
  - The workspace tooling has to cope with a Node server and browser bundles side by side (from v0.2).
  - The core must avoid every DOM type, so `fetch` and `IndexedDB` hide behind ports.
  - Interfaces (ports) cost some up-front design. That's mitigated by keeping their number small, and an ADR is needed to add one.
- **Follow-up:** the tech-stack stage chose pnpm, Vite and Vitest (ADR-0015, tech stack §1).

## Alternatives considered
- **Separate repositories (app, server, shells):** rejected. The shared normaliser and search code would need publishing and versioning. That's too much ceremony for one household.
- **A different server language (Go, Python):** rejected. It would duplicate the Xtream quirks and the search rules, and invite subtle mismatches.
- **A framework-coupled core (UI framework state inside services):** rejected. It would block the Node and worker reuse, and tie the native shells to a v0.1 UI choice.
- **Microfrontends or a plugin runtime:** rejected as over-engineering. Static feature modules plus lazy routes are enough.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Package scope `@salon/` (was `@ftv/`), repository `salon`. Release names v0.1 / v0.2 / Later. `apps/android-launcher` is a v0.1 app (default CHiQ route), no longer conditional. `tools/gate0-probe/` is hand-written with no build. The core also holds the content-language classifier. | OD-02 D-2, OD-03, OD-04, CTO M-1, M-6, ADR-0019 |
| 2026-12-25 | `apps/android` and `packages/platform-android` replace three planned packages that were never made: `apps/android-launcher`, `apps/android-tv`, `packages/platform-capacitor`. Kotlin enters the repository, in `apps/android` only. | `AND-01`; OD-22; ADR-0021; AM-47 |
