# CMP-06: the genre, the year and the rating that a provider leaves empty, from TMDB

| | |
|---|---|
| Release / milestone | v0.2 (07 §5 row 24, brought forward by OD-29) |
| Priority, size | S; M, in four small pull requests (§5) |
| Lane, author | L4 server/companion (BE-1); TL for the contract; L1 (OPS) for the key's runbook step; L6 for About |
| Reviewer | The TL (security, contract); BE-2 for the matching |
| Design PR first? | Yes, with `US-72`: ADR-0024 §9 |
| Brief written by, date | TL, 2026-12-25 |
| Status | Design in review. PR 1 and PR 2 can start once it is merged: **no key is needed before PR 4** |

## 1. Goal
"Films 2026, comedy" needs a genre and a year, and many lists give neither. TMDB has them. The home server asks it at night, with the owner's key, and puts the answers beside the titles of its indexes. No device ever asks it. Without a key everything works as before.

## 2. Acceptance criteria
**US-73 AC1 to AC6** (PRD §4, E4), in review in the same pull request: only what is empty and only on a sure match (AC1); only a title, its year or its TMDB number leaves the house (AC2); nothing without a key, all deleted when it is taken away (AC3); nothing kept over 6 months, nothing on a device (AC4); at night, one request at a time, giving way to a build (AC5); logo and notice in About (AC6).

## 3. Contracts and types
- **Contract, PR 1:** `ItemSummary.tmdbId?: number`, filled for `role: 'server'` only, as `genre` is. The lists' `tmdb` field isn't read today (`sources/xtream/lists.ts`), nor may it be on a device.
- **The requests** (TMDB's API version 3, read on 2026-12-24):

| When | Request | Used from the answer |
|---|---|---|
| The provider gives a number | `GET /3/movie/{id}`, `GET /3/tv/{id}` | `genres`, `release_date` or `first_air_date`, `vote_average`, `vote_count` |
| Else a title and a year | `GET /3/search/movie?query=…&year=…`, `GET /3/search/tv?query=…&first_air_date_year=…` | The same, and `genre_ids`, `title`, `original_title` |

  The key goes in `Authorization: Bearer …`, never in the address, so it can't be in a log line. The names of the `tv` fields and parameters, and TMDB's genre numbers, are written from memory: **UNVERIFIED** until PR 4 checks them against `GET /3/genre/movie/list` and `/tv/list`.
- **A sure match:** the number exists; or, among the answers of the search, exactly one whose title or original title has the same words (`titleFactsOf`, as US-71) **and** the same year. Two of them, or none, or no year: nothing, and that is remembered too.
- **What is kept,** one file an instance, numbers only, about 20 bytes a title: a hash of the title and the year (or the number), genre bits (`GENRE_IDS`), year, rating in tenths, a class of votes, the day, the state (found, nothing). No title in words, no account, no provider.
- **What it fills in the index file:** `TitleFacts.genres`, `years`, `ratings`, where they are 0. A flag in the header says that the file holds TMDB's facts. The order: the provider's own, the name of its category (US-72 PR 5), TMDB.
- **A rating counts** from 50 votes on; under it, none (a proposal, one number).

## 4. Doc sections that apply
ADR-0024 §9; ADR-0011 §1, §6 and the companion's `search-index/DESIGN.md` §5 (the file), §7 (memory), §8 (the provider, the outgoing guard); 06 §3.5 (settings and secrets), §4.8 (the firewall); US-58, US-59.

## 5. The pull requests
| PR | What | Lane | Waits for |
|---|---|---|---|
| 1 | The contract field, and the lists' number read on the server | TL, L2 BE-1 | — |
| 2 | The client, the match and the cache, against a mock server written by hand: 401, 404, 429 with `Retry-After`, an answer that hangs, two equal titles, a change of year | L4, BE-1 | 1 |
| 3 | The night: the queue, 01:00 to 07:00 in the server's time zone, the facts written into the index files at its end, the deletions; counts in the log | L4, BE-1 | 2, `US-72` PR 5 |
| 4 | The key: `SALON_TMDB_KEY_FILE`, a runbook step `E3` as `E2` has for `index-hmac.key` (root and the instance's group, 0640); About with the logo and the notice; the first night on staging | L1 OPS, L6; the window is the orchestrator's | 3, **the owner's account and key (O-34)** |

**The night's order:** films of this year and the two before without a genre; the same for series; then every title that lacks something, newest added first; last, the facts older than 150 days. No list of what somebody opened is made or kept.

**The time:** the five accounts measured have 133,647 films and series (docs/09 §2.7). At 4 requests a second that is 9 h 17, so two nights at one request each and four at two; less for the titles that several accounts share and those that lack nothing. How many lack something: UNVERIFIED, the build's log says it since US-64 PR 1.

**Must not touch:** the matcher, `core/domain/smart` but for reading `GENRE_IDS`, the player.

## 6. Dependencies
`CMP-03b`, `CMP-05` and US-64 PR 1 and 2, merged. The outgoing guard (`outbound.ts`): one fixed host, `api.themoviedb.org`, HTTPS only, no redirect followed. CT 110's firewall lets it out as it does the providers (06 §4.8); to check in PR 4's window.

## 7. Test plan
- **Unit:** the match, on invented films: same title and another year, two films of one title and year, a title in French whose original is English, an Arabic one, no year, a wrong number. The mapping of TMDB's genres to our 16: each of theirs goes to one of ours or to none, in a table.
- **The queue,** on a fake clock: it starts and ends on time; a build pauses it; a 429 waits as told; five in a row end the night; a restart goes on where it was; nothing older than 180 days is left, also after two months without the server.
- **No key:** no request, no file, and the files that were there are gone; the index files with the flag are deleted, and built again when a device asks.
- **Privacy:** the mock server records every request: only the title, the year or the number and the key are in it. No log line has a title or the key.
- **No TMDB content anywhere:** the mock's answers are written by hand for films that don't exist. No recorded answer, no picture, no real title in a test, a pull request or a chat: its terms exclude any use with an AI application, and agents write this code.

## 8. Budgets
- 4 requests a second at most (TMDB speaks of about 40), one at a time. An answer of 20 KB at most (UNVERIFIED) gives under 0.7 Mbit/s at night.
- Memory: the cache is read once a night, under 3 MB for the five accounts. Nothing resident by day.
- A device: nothing but the notice and the logo, in About's own chunk.

## 9. Privacy and safety notes
- Rule 2: the key is made and typed by the owner. It never is in the repository, a log, a transcript or a chat; no agent makes an account.
- Rule 12: no title in a log: counts, times and codes only.
- **The logo is one image more in the build:** SEC-08 has to allow that one file by its hash, and ADR-0001 item 1 says "images other than the app's own icons". The orchestrator settles its words with PR 4. It is smaller than Salon's own mark.
- The notice, word for word: "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB."

## 10. Out of scope
Pictures, plots, cast, similar films, trailers, French titles (07 §6.2 row 3); TMDB's own lists of a year (`/discover`); a wrong match corrected by hand; the Live programmes; TMDB on a device.

## 11. Open points
- **Owner:** the account and the key (O-34), when PR 3 is merged, not before.
- **UNVERIFIED:** the share of titles without a genre or a year; how many matches a title and a year give, above all for Arabic titles; the size of an answer; the genre numbers; that a household's player with a public repository counts as non-commercial: we read the terms so, nobody asked TMDB.
