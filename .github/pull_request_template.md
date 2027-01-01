<!--
Title: Conventional Commits, checked by CI (docs/04 §7.4), for example "feat(ui): add the zapping banner".
No real credentials, provider hosts, user names, tailnet names or personal data anywhere in this PR
(AGENTS.md non-negotiable 2). Use http://provider.example:8080, USER, PASS, <lan-address>, <tailnet>.
-->

Refs: <!-- backlog ID(s), for example US-20 -->

Brief: `docs/briefs/<ID>.md` (status line: "In progress (PR #n)")
Lane: <!-- L1–L9 or Contracts (docs/lanes.md) -->

## What changed
<!-- Short. Say what a reviewer cannot see from the diff. -->

## How I verified it
<!-- Commands run and their result: pnpm verify, pnpm build && pnpm build:check, tests added. -->

## Checklist (docs/07 §8.2)
- [ ] `pnpm verify` is green (and `pnpm build && pnpm build:check` if the build, the app or a gate changed).
- [ ] I stayed inside my lane's folders, or the cross-lane change is announced (docs/07 §7.2).
- [ ] **Budgets:** size within 150 KB first JS · 60 KB per screen · 15 KB entry CSS · 64 KB all CSS · 400 KB first load (gzip, `check-budgets`), or not affected. Numbers: <!-- before → after, or "n/a" -->
- [ ] **SEC-08:** no content, real host, credential or stream URL in code, fixtures, logs or the build (`pnpm build:check` and `sec08:fixtures` clean).
- [ ] **ADR needed?** No / Yes: <!-- ADR number, or why a decision changed -->
- [ ] **Port or contract changed?** No / Yes: <!-- core/ports, core/domain/ids, Data API, error codes, core/schemas, SalonHost: contract PR, TL + one agent per consuming lane; a port change also needs an ADR -->
- [ ] **New dependency?** No / Yes: newest release at least 14 days old, recorded in `docs/toolchain-lock.md`, flagged for the TL.
- [ ] **Screenshots and traces** (UI changes): mock data only, no real account, channel, poster or host.
- [ ] Tests at the right level (unit, component, browser mode; E2E only for a P1 journey or a TV-only behaviour); a bug fix adds a test that reproduces it.
- [ ] Device-specific checks are listed below for the next owner session, or there are none.

## UNVERIFIED
<!-- Everything nobody has tested yet (devices, CI paths that only run on main, ...). Write "none" if empty. -->
-

## Open questions
<!-- For the TL, PO or DL, each with who answers it. Write "none" if empty. -->
-
