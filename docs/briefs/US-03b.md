# US-03b: Smart paste reads several labelled fields on one line

| | |
|---|---|
| Release / milestone | v0.1 M2 (owner request, 2026-12-19); extends US-03 (ONB-03) and CORE-04a's parser |
| Priority, size | M; S |
| Lane, author | L2 Core data; BE-1 (`core/sources/xtream/paste.ts`), with one onboarding test in L6 as a listed edit |
| Reviewer | A different agent (BE-2, or FE-2 for the onboarding test) |
| Design PR first? | no: a parser rule behind the frozen `PasteResult`; no contract change |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-19, from the owner's request, PRD US-03, CORE-04a's brief; review: PO |
| Status | In review (PR #1) |

## 1. Goal
The owner's providers send the account on **one line** with emoji labels: `👩 User: USER 🔑 Pass: PASS 📡 Host: http://provider.example:8080` (placeholders; the first emoji carries a zero-width joiner). `parseXtreamPaste` reads one label per line, so the first label swallows the rest of the line, its value is no longer one token, and the paste fills nothing. This item cuts a line where each label starts and reads each part as the line it would have been, so the US-03 paste box fills Server, Username and Password for confirmation. Nothing else in the flow changes.

## 2. Acceptance criteria (the orchestrator's task, each a test on placeholders)
1. The example above gives server `http://provider.example:8080`, username `USER`, password `PASS`.
2. Any order of the three fields, with or without emoji, with or without a space after the colon.
3. Fields separated by ` | `, ` - `, `, `, ` • `, tabs or several spaces.
4. Emoji with a zero-width joiner or a variation selector (U+200D, U+FE0F) and other decoration before a label.
5. Other labelled information on the line (`📅 Exp: 2027-01-01 👥 Max connections: 1 ✅ Status: Active`) ends the previous value and is ignored; the three fields are still read.
6. `host:` inside a URL (`http://host.example:8080`) or inside a value never starts a field; the URL keeps its port.
7. A value that is itself a label word works: `User: user Pass: pass Host: http://provider.example:8080`.
8. A label word right after another label's separator is that field's value: the password `pass:1` in `Pass: pass:1`.
9. A host without a scheme (`Host: provider.example:8080`) works as today.
10. An M3U link with credentials on the same line as Host agrees as today: Host names the server; conflicting values leave the field out.
11. The same message one field per line, and every existing paste test, still pass.
12. Nothing is guessed: two different user names give no user name, as today.
- **US-03 AC1–AC4** stand as written (07 §4.2 row 37; `docs/briefs/US-03.md` §2); **AC2** "No other text is guessed."
- The parser stays pure, within `MAX_PASTE_LENGTH` (16 KB), and readable: a short comment states the rule that splits a line.
- One test in `ui/features/onboarding`: pasting the one-line message into the paste box fills the three fields for confirmation (the existing US-03 flow).

## 3. Contracts and types
- **Frozen, consumed as is:** `PasteResult<Config>`, `SourceFactory.parsePaste` (`core/ports`); `parseXtreamPaste(text): PasteResult<XtreamConfig> | null` keeps its signature. **No contract change.**
- **New, private to `paste.ts`:** `splitFields(line): Part[]` (text, sure) and its helpers; `Found` holds sure and unsure values; `portReadings`, `serverOf`, `readWith` and `agreed` keep what every reading gives. `readLabel` is unchanged in effect.
- **The rule** (comment on `splitFields`): a value is the one token after its label's separator, even a label word (`pass:1`) or an address; a label that ends with its separator (`User:`) is never a value, as on the next line. The next part starts right after the value and its label is read as a line's (at most four words naming one field; longer is a sentence). The value is kept when a break follows it (an emoji or other decoration, `|`, `-`, `•`, a list number, a comma, a tab or several spaces) or when one word comes before the next separator; otherwise which words are the value's is unknown and the part is **unsure**: its field holds its first token or no value, and a field keeps only what every reading gives. So `Pass: PASS Old password: OTHER` gives no password and `Port: 8080 RTMP port: 25462` no port, as on separate lines, while `Host: http://provider.example:8080 Port: 8080 Max connections: 1` keeps the server (both readings agree). A comma or semicolon ending a part is the list's.

## 4. Doc sections that apply
PRD US-03 (AC2 "No other text is guessed"); 05 §4.2 (smart paste box: wording unchanged); `docs/briefs/CORE-04a.md` §2 "Never guess, in checks"; 03 §7.5 (credentials stay out of the config).

## 5. Files and lane
- **Written (L2):** `packages/core/src/sources/xtream/paste.ts`, `paste.test.ts`; this brief.
- **Outside the lane, listed:** one test in `packages/ui/src/features/onboarding/paste.test.tsx` (L6). It uses the form's stand-in session: a feature may not import `core/sources` (dependency rule `ui-uses-services-only`), so the stand-in answers what the parser gives for that text, which `paste.test.ts` proves.
- **Must not touch:** contracts, `apps/web` (the root's `parsePaste` passes the parser through unchanged), the form's words, docs/07.

## 6. Dependencies
CORE-04a, US-02, US-03: merged. No Gate 0 result.

## 7. Test plan
- **Unit (`core`), table-driven:** criteria 1–12 each; the separators table (also with labels of several words); headings, Arabic labels, keycap and numbered lists, the last value on the next line; never-guess: two user names, a two-word value or a label of several words after one space, a sentence after a value, an unlabelled address, and unsure parts checked against the same fields one per line (`Old password`, `RTMP port`, `HTTPS port`, `Backup server` after a value: left out; an unsure value that agrees: kept). "Two fields on one line" (`Username: USER Password: PASS`) now reads both and moved to the new table.
- **Component (`ui`):** the one-line message pasted into the box, desktop and touch: the three fields fill, the note names them, the focus goes to Check account, nothing is checked.
- **Device checks** (owner, staging): paste the provider's real one-line message on the laptop and on the Fold 4 (Chrome): the three fields fill for confirmation.

## 8. Budgets
About 1 KB more first-load JS (the parser is on the main thread). No CSS. Paste text above 16 KB is not parsed; the split is linear in the line's length.

## 9. Privacy and safety notes
Pure and offline; nothing is logged. The root still hands every pasted credential to the redactor. Tests use `provider.example`, `host.example`, `other.example`, `USER`, `PASS`, `OTHER` only; invisible characters are built from code points, never written in the source.

## 10. Out of scope
Fields glued without a space (`User:USER,Pass:PASS`), unlabelled values, M3U detection, any change to the form's words or flow.

## 11. Open points
1. **A label of several words after a value and one space** (`User: USER Mot de passe : PASS`, `Password: PASS Server URL: …`): the value before it is left out (`Mot` could be the username's); with an emoji, `|`, `-`, `•`, a comma, a tab or two spaces between them both are read. A list of known label phrases could relax this (PO). Pre-existing, for the backlog: `HTTPS port` and `RTMP port` count as `port`, so such a line removes a Host typed without its port.
2. **Criterion 8, read narrowly:** a label word with its own value glued (`pass:1`, `user`) is a value; a bare label (`User:`) after a separator starts a field, so `User: Pass: PASS` gives the password and no username, as on two lines, and `Login details: User: USER` reads the username (PO).
3. **Unlabelled words after the last value** (`… Host: http://provider.example:8080 Enjoy!`) leave that value out, as on a line today (PO).
4. The hint "a message with lines such as Server, Username and Password" still fits; no wording change (05 §4.2).
5. UNVERIFIED: the exact characters of the owner's real messages (other emoji, other separators); only placeholders were tested.
