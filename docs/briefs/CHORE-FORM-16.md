# CHORE-FORM-16: a press isn't lost when the TV's form moves

| | |
|---|---|
| Release / milestone | v0.1 "Watch", found on staging on 23 December |
| Priority, size | M; S |
| Lane, author | L5 Shell, focus, design system; FE-1. `features/onboarding` and one test of `features/settings` are lent by L6 |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-23 |
| Status | In review (PR #PRNUM) |

## 1. Goal
In the TV's layout with a mouse (a laptop with `?ui=tv`; later the LG's pointer), a press on **Check account** did nothing about once in twelve. While a field is edited the form is shifted up, to leave room for the keyboard. The press takes the focus from the field, so the form came down between the button's `mousedown` and its `mouseup`: the release landed on a field, and there was no click. OK on a remote isn't concerned.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-23)
1. The form stays where it is as long as a pointer is down, and comes down after the click. No timer that guesses.
2. Fixed once, for every screen that shares the shift.
3. The phone and the real on-screen keyboard keep working as they do; a press that ends outside the button still does nothing.
4. A test in a real browser that fails without the fix and doesn't depend on luck.
5. In a commit of its own: the TV's header and a held key's race together. The header leaves and comes back once, never in the middle.
6. Two layout tests that failed on a loaded machine wait for a state, if that is why they failed.

## 3. Contracts and types
None.

## 4. Doc sections that apply
05 §4.2 (the edited field above the TV's keyboard; **a rule added here**), §5.6 (the pointer), §3.2 (the header).

## 5. What was decided
- **Where:** `useTvLift` in `account-form-screen.tsx` is the only shift made for a keyboard. Three screens share it: Add an account, Replace details, and the check card with its nickname. There is no PIN form yet. The other pages that move with the focus already ignore a pointer's.
- **How:** a shift asked for while the main button is down waits. It comes in the first frame after the `mouseup`, and the click comes in the same task as that `mouseup`.
- **A finger's tap** sends the same two events. With reduced motion, where the form jumps instead of sliding, its click was lost too.
- **A release that never comes** (text dragged away, another window) can't hold the form: the next key also ends the press.
- **The two tests** fail in the same way with a Chromium held to 30 % of a processor. Settings waited 300 ms for a slide that starts with a drawn frame: it waits for the end of the transitions now (`atRest`). The arch window had eight screenshots in one test, and the last one got what was left of its 15 s: one test for each now, and the same for the lamp's light, which ran out of time in the same way.

## 6. Files and lane
`ui/features/onboarding/account-form-screen.tsx`, `form-press.browser.test.tsx` (new), `ui/shell/test-support.tsx`, `header-slide`, `touch-layout` and `settings-layout.browser.test.tsx`, 05 §4.2.

## 7. Dependencies
None.

## 8. Test plan
- **Chromium (`form-press`):** the button held longer than the movement on the three screens; a release outside; a press on another field; a release that never comes; a tap with reduced motion.
- **Owner (staging, a laptop with `?ui=tv`):** fill in the form, click **Check account** ten times over.

## 9. Budgets
First-download JS unchanged: the form is a lazy chunk.

## 10. Privacy and safety notes
None. Placeholders in the tests.

## 11. Out of scope, open points
- **Another way to lose a press, not fixed:** when the server is the last field edited and its clean-up says something, the line that comes under it pushes **Check account** down between the two events, on the phone too. Numbers in the PR.
- UNVERIFIED on the LG: whether its pointer always sends a `mouseup`.
