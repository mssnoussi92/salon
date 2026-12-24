# CHORE-CI-17: The browser's install can't take CI's 20 minutes

| | |
|---|---|
| Release / milestone | v0.2, round 17 |
| Priority, size | M; S (an orchestrator chore, no row in 07 §4) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-24 |
| Status | In progress |

## 1. Goal
On 24 December the step "Install Playwright Chromium" took 1,010 s of a job that may take 1,200, and a good pull request went red. The step must be short, and when a server is slow it must fail early and name it.

## 2. What the runs say
Every CI run from 19 to 24 December (400): median 27 s; 19 took more than a minute, 12 three minutes or more. The last 40: 17 to 42 s, and the one of 1,010 s. In the logs of the 16 slowest and of 41 others:

| Part | Usual | Slowest |
|---|---|---|
| `--with-deps`: apt, 15 MB of lists and 23 MB of packages from Azure's Ubuntu mirror | 20 s | **1,002 s** (24 KB/s) |
| The browser, from `cdn.playwright.dev` | 8 s | 10 s |

apt was the slow part every time. It installs nothing Chromium needs: nine font packages, and newer versions of 13 packages the image already has.

## 3. Acceptance criteria
1. The step asks nothing of apt while the image has every library Chromium needs. If one goes missing, the step fails and names it.
2. A try has a limit; a second one follows; two slow tries end within 4 minutes, with an error that names the server.
3. A cache of the browser only if a run with it is clearly shorter than one without (measured on this pull request).
4. A pull request, from a fork or not, can't put anything in a cache `main` reads. No secret, `contents: read`, no `pull_request_target`.
5. `nightly.yml` and `release.yml` use the same step. The two required checks keep their names.

## 4. Files
- **Writes:** `.github/actions/playwright-chromium/`, the step in `ci.yml`, `nightly.yml` and `release.yml`, `tools/playwright-chromium.test.ts`, `docs/toolchain-lock.md` (CI actions), this brief.
- **Must not touch:** anything else.

## 5. Test plan
The script with a stub in place of pnpm (a good try, a slow one then a good one, two slow ones, a browser that doesn't start); by hand with the real Playwright and a slow server on loopback; CI on the pull request; the nightly workflow started by hand on the branch.

## 6. Out of scope
Firefox and WebKit for the E2E runs (`QA-03`): they do need packages the image lacks.
