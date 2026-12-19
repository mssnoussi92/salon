# US-03c: Smart paste ignores the HTTPS, SSL, TLS and RTMP ports and addresses

| | |
|---|---|
| Release / milestone | v0.1 M2 (follow-up of US-03b, its open point 1 and PR #1's open question 5); extends US-03 (ONB-03) and CORE-04a's parser |
| Priority, size | M; S |
| Lane, author | L2 Core data; BE-1 (`core/sources/xtream/paste.ts`) |
| Reviewer | A different agent (BE-2) |
| Design PR first? | no: a parser rule behind the frozen `PasteResult`; no contract change |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-19, from the orchestrator's task and `docs/briefs/US-03b.md` §11.1; review: PO |
| Status | In review (PR #14) |

## 1. Goal
Providers' messages often add `HTTPS port: 8443`, `RTMP port: 1935` or `SSL port: 443`, on their own line or on the one-line format (`👩 User: USER 🔑 Pass: PASS 📡 Host: http://provider.example:8080 🔒 HTTPS port: 8443`, placeholders). Today such a label counts as `port`: it disagrees with the plain `Port:` or with the port typed in the Host, so the paste fills no server, on one line and on separate lines. This item reads those labels as another protocol's and ignores them, as EPG lines are, so the Host and a plain `Port:` fill the server again.

## 2. Acceptance criteria (the orchestrator's task, each a test on placeholders)
1. A port label qualified by `https`, `ssl`, `tls` or `rtmp`, in any order and case, with or without brackets, dashes or underscores (`HTTPS port`, `Port HTTPS`, `port (ssl)`, `Port [SSL]`, `rtmp_port`, `HTTPS_PORT=`, `SSL-Port`), the French forms (`Port HTTPS :`, `Port (SSL) :`, `Port RTMP :`) and the Arabic port words with a qualifier (`منفذ HTTPS`, `بورت RTMP`) is ignored, as an EPG line is.
2. A plain `Port:` keeps working as today, `HTTP port:` included; two plain ports, or a plain port against the typed one, still give no server.
3. Each qualified label is tested on separate lines and on one line, with and without a plain `Port` line, with a Host with and without its port: the result is what the same text gives without that label.
4. A server, host or URL label qualified the same way is ignored, even when it is the only server (decision in §3).
5. Every existing paste test passes unchanged, except the two US-03b rows that encoded the old behaviour (§11 point 1).
6. The parser stays pure, within `MAX_PASTE_LENGTH` (16 KB), and nothing is guessed.

## 3. Contracts and types
- **Frozen, consumed as is:** `PasteResult<Config>`, `SourceFactory.parsePaste` (`core/ports`); `parseXtreamPaste(text): PasteResult<XtreamConfig> | null` keeps its signature. **No contract change.**
- **Private to `paste.ts`:** `OTHER_PROTOCOL_WORDS = ['https', 'ssl', 'tls', 'rtmp']`, which apply to the `server`, `link` and `port` labels only (a credential label is read as today). `readLabel` now answers `field: 'ignored'` for these labels and for EPG labels, instead of null: the label is still a label, so a bare label on the line before (`Password:`) never takes it as its value. Before, `rtmp_port:1935` was a port label and so never a value; with a plain null it would have become the password. An EPG line takes the same path, which fixes the same gap for it.
- **The split is unchanged** (`splitFields`, US-03b): a qualified label is cut and read whole, like every label of several words. So with one space and no break before `HTTPS port:` the value before it stays unsure (§11 point 2); with an emoji, `|`, `-`, `•`, a comma, a tab or two spaces it is sure, and a one-token label (`rtmp_port:`, `HTTPS_PORT=`) leaves it sure too.
- **Decision for addresses: always ignored, even as the only server.** Salon uses the provider's plain-HTTP address (ADR-0013; the owner's provider's HTTPS port answers Cloudflare 521). A label that says HTTPS, SSL, TLS or RTMP names, in the message's own words, another address than that one. Taking it as a fallback would need port rules of its own (an `HTTPS port` line belongs to it, a plain `Port` doesn't), and each corner fills an address the check then refuses: `HTTPS host: https://provider.example` with `HTTPS port: 8443` would give `https://provider.example` on the wrong port, `SSL host: provider.example:8443` would give plain HTTP on the TLS port, and an RTMP server isn't an Xtream API at all. Deriving the plain address from it (its host plus a plain `Port`) would be a guess. So the Server field stays empty for the person to type, and the username and password still fill. A `Server:` label whose value is `https://…` is not qualified: it's kept as typed and the form flags it (US-02 AC3), as today. A link that carries credentials is still read wherever it is (US-03 AC1), as an EPG link is.

## 4. Doc sections that apply
`docs/briefs/US-03b.md` §3 (the split, unsure parts) and §11.1; ADR-0013 (plain HTTP, the provider's HTTPS port); PRD US-03 AC2 "No other text is guessed"; `docs/briefs/CORE-04a.md` §2.

## 5. Files and lane
- **Written (L2):** `packages/core/src/sources/xtream/paste.ts`, `paste.test.ts`; this brief.
- **Outside the lane:** none. Must not touch: contracts, `apps/web`, the onboarding feature and its words, docs/07.

## 6. Dependencies
US-03b (PR #1): merged. No Gate 0 result.

## 7. Test plan
- **Unit (`core`):** every qualified port spelling of criterion 1, each in four cases (Host without its port and a `Port` line; Host with its port; Host with its port and a `Port` line; Host without its port and no `Port` line), each case on separate lines, on one line with ` | `, on one line with an emoji before every field, and on one line with single spaces and the qualified label first. The owner's one-line format with `🔒 HTTPS port` and `📺 RTMP port`; one-token labels after a value; `HTTP port` beside `HTTPS port`; a value on the next line; a bare label before an ignored line (RTMP port, EPG). Never guesses: two plain ports, a plain port against the typed one, and with one space before a two-word label the unsure value before it. Ten qualified address labels (`HTTPS URL`, `URL (SSL)`, `SSL host`, `Host_HTTPS=`, `TLS server`, `RTMP server`, `RTMP URL`, `Serveur HTTPS`, `Lien SSL`, `رابط HTTPS`): beside a plain `Host` or `URL` in either order and on one line, alone, with a `Port`. Links with credentials in an `HTTPS M3U` label, alone and beside the Host.
- **Device checks** (owner, staging): paste a real message that lists an HTTPS or RTMP port, on the laptop and on the Fold 4 (Chrome): Server, Username and Password fill for confirmation.

## 8. Budgets
A few hundred bytes of first-load JS (the parser is on the main thread). No CSS. Linear in the text's length, as before.

## 9. Privacy and safety notes
Pure and offline; nothing is logged. Tests use `provider.example`, `epg.example`, `USER`, `PASS` only. No new host, storage or URL.

## 10. Out of scope
`Secure port`, `Port sécurisé` and other qualifiers (PO, §11); a list of known label phrases that would make a value before `HTTPS port` sure with one space (US-03b §11.1, PO); filling the server from an HTTPS address; any change to the form's words or flow.

## 11. Open points
1. **Two existing rows changed (orchestrator).** US-03b's "never guesses, as on separate lines" table checked `Host: provider.example` / `Port: 8080` / `RTMP port: 25462` (and the same with `HTTPS port: 8443`) gives no server on one line and on separate lines. That was the old behaviour this item fixes: on separate lines the server now fills. The rows moved to the US-03c table with both results (separate lines: all three fields; one line with one space: no server, the `Port` before a two-word label being unsure), and the old table keeps the case with `Old port: 25462`, still a port label. No other existing test changed.
2. **One space before a two-word qualified label** (`Host: provider.example Port: 8080 HTTPS port: 8443`): the value before it is left out, as for any label of several words (US-03b §11.1). Providers' one-line messages put an emoji before each label, which keeps it. A known-phrase list could relax this (PO).
3. **The only server qualified** (`HTTPS URL: https://…` and no other): no server is filled (§3). If the PO prefers a fallback, it needs its own port rule (PO).
4. `Secure port`, `Port sécurisé` and a qualifier glued to the word (`PortSSL`) are not recognised: they read as a port or as nothing, as today (PO).
5. UNVERIFIED: the exact wording of real messages that list these ports; only placeholders were tested.
