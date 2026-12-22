# US-05a: Receive from my phone (S04, the TV)

| | |
|---|---|
| Release / milestone | v0.2 V2.1, built in round 14 (OD-16; 07 §4.9 row 34, §5 row 7) |
| Priority, size | M; M |
| Lane, author | L6 Features (`ui/features/handoff`, the receive side); FE-2, with listed edits in `ui/features/onboarding`, `ui/features/accounts` and `apps/web` |
| Reviewer | A different agent: FE-3 or FE-1 (the screen, focus, layouts); BE-2 (the HandoffService as used); the TL for the open points and lean-qr's first use |
| Design PR first? | no: ADR-0012 (amended by `DOC-0012b`, #39), 05 §4.3.1 and US-05 decide the rules, words and frames; CORE-17 (#49) built the service |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-22, from those sections; review: PO |
| Status | In review (PR #50) |

## 1. Goal
On the TV, **Receive from my phone** shows a 6-digit code, a QR code for the same channel's tailnet origin and the time left. When the phone sends one or several accounts, the TV lists them, one row each with its check result, all that can be kept ticked; **Keep ‹n› accounts** saves the ticked ones in one go, a match updating the saved account in place. Nothing of it shows without the companion (staging until `INF-7`, and any outage).

## 2. Acceptance criteria (copied)
- **07 §5 row 7:** "Receive from phone (S04, TV): the code, a lazy QR code (lean-qr) for the same channel's tailnet origin, the validity; then one row per account with its result, all or some kept, a match updated, **Replace** only as an unticked offer (it was the default before OD-16). Hidden without the companion"
- **US-05 AC1:** "Given TV mode and a companion that offers the handoff, when I choose **Receive from my phone** (on the welcome screen, in the account form, next to **Add account** in Accounts, or on the expiry banner), then the TV shows a 6-digit code, a QR code linking to the app's "send" page with the code filled in, and how long the code stays valid (10 min)."
- **AC3:** "… keeping it **updates** that account in place … If its check fails or gets no answer, the saved account stays as it was."
- **AC7:** "Given no companion answers, or it doesn't offer the handoff, then **nothing of it shows** on any device (no disabled button) … If the companion stops answering while a handoff screen is open, that screen says so and offers to type the details."
- **AC9:** "the TV shows one row per account and checks each one with its provider … Active accounts are ticked; an expired, disabled or refused one can't be kept and says why; a new one whose provider didn't answer can be ticked by hand. I press **Keep ‹n› accounts**, focused on arrival, or untick some first. **Nothing is saved before that press,** and leaving asks first."
- **AC10:** "… its row offers **Replace “‹nickname›” with this account**, not ticked. Ticked, it takes that account's place (US-08). Unticked, both are kept."
- **AC11:** "After **Keep**, a toast says how many accounts were saved and updated. The account in use stays the same … The language step (US-63) opens once at most, for that account's server."
- **Task:** never a password or a user name on screen (US-10); nothing logged with a credential; keys first (TV), touch and mouse; EN and FR; happy-dom tests with a fake HandoffService (the code, expiry, several accounts, untick, update vs add, errors).

## 3. Contracts and types
- **Frozen, used as is:** `ServerCapabilities` (`features.handoff`, `appOrigins.tailnet`) through `CompanionClient.capabilities`. **No contract change.**
- **L3's, used as is** (`@salon/core/app`, CORE-17): `createHandoffService`, `createHandoffCalls`, `HandoffReceiver`, `ReceiveState`, `ReceivedAccount`, `ReplaceOffer`, `KeepOutcome`.
- **FE's own, new** (`ui/features/handoff/receive.ts`): `RECEIVE_PATH = '/receive'`, `RECEIVE_FROM_FORM = '/receive?from=form'`, `receiveFeature(deps)`, `ReceiveDeps { available, tailnet, receive(), form, welcome, accounts }`, `ReceiveEntry { path, available }`; `OnboardingDeps.receive?`, `AccountFormDeps.receive?`, `AccountsDeps.receive?` (also the expiry banner's).

## 4. Doc sections that apply
ADR-0012 §5, §8–§11; 05 §4.3 (where it's offered), §4.3.1 (S04: frames, words, focus), §4.1, §4.2, §4.4, §4.5 (the entries), §5.4 (focus maps), §4.14–§4.15; 03 §4.7.

## 5. Files and lane
- **New:** `packages/ui/src/features/handoff/receive*.{ts,tsx,css}` (the receive side only: US-05b's send side shares the folder), its messages `receive-messages.{en,fr}.ts`, its tests (happy-dom and `ui-layout`); `apps/web/src/handoff.ts` (when it shows, the receiver, the deleted-store case), `handoff-service.ts` (the HandoffService's lazy chunk), `handoff.test.ts`; this brief.
- **Listed edits:** `features/onboarding` (welcome, TV form, their test harnesses), `features/accounts` (Accounts' top line, the expiry banner, `row-words.ts`'s expiry words shared, their test harnesses), `i18n/{en,fr}.ts`, `ui/src/index.ts`, `ui/package.json` + lockfile (`lean-qr: catalog:`, already pinned), `apps/web/src/app.ts`.
- **Must not touch:** the frozen contracts, `core/**`, docs/07, the S05 screen.

## 6. Dependencies
CORE-17 (#49), CMP-02 (#46), US-04, US-08 merged. Staging has the companion (INF-7, #45).

## 7. Test plan
- **Component (happy-dom, real shell, a fake receiver):** the code and its QR target, the time left, a new code on expiry, the helper not answering, what can't be read; two and three accounts arriving, checking, untick, All, update vs add, the Replace offer, Check again, Keep and its toast, a failed save, Back's question; the entries shown only with the companion, by keys, pointer and touch, EN and FR.
- **Browser (`ui-layout`):** the code page and the list in TV, desktop and touch.
- **Look:** the test build with `pnpm companion:dev` and the mock provider (accounts a and b) at TV 1920×1080, desktop 1366×768, touch 884×1104 (French).

## 8. Budgets
First download 150 KB: the feature's entry and the entries' buttons only; the screen, its words' logic, the HandoffService (with Valibot) and lean-qr (about 4 KB) are lazy chunks. One poll every 2 s while S04 shows a code, at most 300.

## 9. Privacy and safety notes
Rows show the masked nickname and host only (CORE-17 masks them); no user name, password, code or token is logged. The received accounts live in the receiver until Keep, `newCode` or `dispose` (S04 closing). Non-negotiables at risk: 2, 6 (no secure-context API: the QR code is drawn as SVG), 11 (no inline style), 12.

## 10. Out of scope
S05 Send to TV (US-05b); the "Account expired" panel's button (05 §4.14.2, errors feature); encryption (AC8); receiving on a phone or laptop (Later, 05 §4.1).

## 11. Open points
See the PR body (TL, PO).
