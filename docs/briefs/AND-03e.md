# AND-03e: The phone app receives accounts from another device

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery |
| Priority, size | M; S |
| Lane, author | L6 Features; FE. Small parts in L3 (`core/app/handoff`) and in the composition root |
| Reviewer | A different agent, one that starts from "what is lost when the app is hidden?" |
| Design PR first? | no: the handoff exists (ADR-0012, `US-05a`, `US-05b`) |
| Brief written by, date | FE for the orchestrator, 2027-01-02 |
| Status | #298, then what its review left: the checks cut while the app is hidden (§2, rows 7 and 8) |

## 1. Goal
The household has about twenty accounts in its phone's browser. The Android app has a storage of its own, and there only a TV could receive. The same phone now sends from its browser to the app, by the code that exists. It is an opening of what is there: no server work, no second screen.

## 2. Acceptance criteria (the orchestrator's decisions, 2027-01-02)
| # | Check | Proved by |
|---|---|---|
| 1 | In the Android app, on touch: **Receive from another device** on Welcome, above the add form (not in replace mode) and in Accounts. On the web a phone still only sends | `receive-here.test.tsx`, `receive-entries.test.tsx`, `welcome.test.tsx` |
| 2 | The same S04: the code large, its time left, what to do with our own screens' names; the QR code on a tablet and the Fold opened only; then the accounts and **Keep** in the slot | the same; `receive-here.browser.test.tsx`: 412 × 915, 344 × 882, 915 × 412, 884 × 1104, in French and English |
| 3 | The protocol doesn't change. S05 keeps its name, **Send to TV**, and says "the other device" of the one that receives | `send.test.tsx`, `wire.test.ts` as before |
| 4 | Hidden while the code is typed: the same code, asked at once when the app is shown, the accounts there; an expired code gives a new one by itself | `receive.test.ts`; `apps/web/src/android/kept.test.ts`, with the whole app, hidden and its timers stopped |
| 5 | Without a home server, or a silent one, it opens the page where its address is typed | `apps/web/src/android/start.test.ts` |
| 6 | No login, code or token in the log | `kept.test.ts` |
| 7 | A check that got no answer while the app was hidden is made again by itself when it is shown; a refusal isn't | `receive.test.ts` (twenty accounts on two servers), `kept.test.ts` |
| 8 | What **Keep** leaves out is said beside it, with **Check again**, wherever the page is; a new code says that nothing arrived with the last one | `receive-here.test.tsx`, `receive-here.browser.test.tsx` in the four sizes |

## 3. Contracts and types
None changes. `HandoffServiceDeps` gains `lifecycle?: Pick<Lifecycle, 'on'>`, given in the Android app alone. `receives(mode)` and `placeWords(mode, translator)` (`ui/features/handoff/here.ts`) are the one place that says who receives and how the device calls itself.

## 4. Doc sections that apply
ADR-0012 §1, §8.1, §11 (AM-83); ADR-0021 §3.4, §5 (`lifecycle`); 05 §4.1, §4.3, §4.12.5.

## 5. Files and lane
`core/app/handoff`, `ui/features/{handoff,onboarding,accounts,home-server}`, `ui/i18n/{en,fr}.ts`, `apps/web/src/{app,handoff}.ts`. Not touched: the player, the TV's Movies and Series, `core/app/salon`, `server/companion`, any Kotlin.

## 6. Dependencies
`AND-03` (the home server's address), `AND-05a` (the app on the Fold), both merged.

## 7. Test plan
§2's table. By hand: the app's page with the fake bridge beside a browser that sends, over `pnpm companion:dev` and the mock provider. **On the real phone:** row 3 of [the phone's checklist](../qa/checklist-phone-app.md).

## 8. Budgets
First download 150 KB of JavaScript, 64 KB of CSS: the words are in the app's catalogue only, the screen is the lazy one.

## 9. Privacy and safety notes
The accounts go through the home server's memory only, once, as before. Nothing new is stored, sent or logged.

## 10. Out of scope
Accounts on the home server ("Salon anywhere", OD-33). Receiving in a browser on a phone. Keeping without a press (J11), which stays the TV's.

## 11. Open points
- UNVERIFIED on a real phone: how long Android lets the hidden page run, and the network as it wakes up. The design needs neither: what counts is the question asked on return.
- UNVERIFIED too: whether the phone's network is there at the very moment the app is shown. If it isn't, the checks made again fail at once, and the line beside Keep has **Check again**.
- If Android ends the hidden app, the code is lost with it: Receive again gives another one. What was sent to the lost code is deleted by the home server after 10 minutes at most, and is sent again.
