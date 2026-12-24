# CHORE-FORM-17: a press isn't lost to a line that the press itself brings

| | |
|---|---|
| Release / milestone | v0.1 "Watch", found by CHORE-FORM-16 (#115) on 24 December |
| Priority, size | M; S |
| Lane, author | L5 Shell, focus, design system; FE-1. `features/onboarding` and `features/handoff` are lent by L6 |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-24 |
| Status | In review (PR #NNN) |

## 1. Goal
A tap on **Check account** did nothing when the server was the last field edited and its clean-up had something to say. The press takes the focus from the field, the line comes under it, and the button moves (48 px on the phone, 28 on the desktop, 39 on the TV) before the release: no click. A second press worked.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-24)
1. Fixed once, for every form that shares the field and its line: what moves the page waits for the release and comes right after the click, with what #115 made. No timer, no line kept empty.
2. What the click checks is always the cleaned address.
3. Enter, the phone's Go and a remote's OK work as before; the line is still tied to its field for a screen reader.
4. The same fault is looked for elsewhere, once: a blur that adds, removes or resizes something above a button.
5. Tests in a real browser that fail without the fix, on the three layouts, the press held longer than the movement.
6. In a commit of its own, what #115's review left about the tests (`atRest()`, two tests of `header-slide`).

## 3. Contracts and types
None.

## 4. Doc sections that apply
05 §4.2 (**its rule is widened here**), §4.3.2 (Send to TV's new account), §5.6.

## 5. What was decided
- **Only what is shown waits.** The model still cleans the address as the field is left, so the click reads the cleaned one, and a link that fills the other two fields still enables the button in time. Making the clean-up itself wait would have lost both.
- **One mechanism:** #115's press, taken out of the TV's form into `ui/components/pointer-press.ts` (`pointerPress`, `useStill`). The kit's `TextField` holds its own line with it, so every form has it. The TV's shift reads the same store, and takes its measure once the new line is on the page.
- **A line kept empty** would cost the phone 28 to 48 px under each field for good, on a form that already fills it.
- **Found by the same look, and covered:** the paste box's note, for text typed there (account form, Send to TV); in Send to TV, the last problem's panel, which that text takes away. The nickname (check card, Rename) and the six-digit code change nothing when they are left. There is no PIN form.

## 6. Files and lane
`ui/components/{pointer-press.ts,field.tsx}`; by L6's loan `onboarding/account-form-screen.tsx` and `handoff/send-screen.tsx`; tests and their support (`press.test-support.ts` new); 05 §4.2.

## 7. Dependencies
None.

## 8. Test plan
- **Chromium:** `form-press` (TV, desktop, phone: the button pressed at 10, 50 and 90 % of its height, Replace details, a refused address, Show, the paste box) and `send-press` (the same three layouts).
- **happy-dom:** `pointer-press.test.tsx`: the keys and another button don't wait; a release that never comes doesn't hold the line.
- **Owner (staging, the Fold 4):** type a server without `http://` as the last field, then tap **Check account** once.

## 9. Budgets
The forms are lazy chunks. First-download JS: unchanged.

## 10. Privacy and safety notes
None. Placeholders in the tests.

## 11. Out of scope, open points
- UNVERIFIED on the iPhone and on the LG: that they send `mousedown`, `mouseup` and the click in that order, as Chromium does.
