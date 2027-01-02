# CMP-06: the genre, the year and the rating that a provider leaves empty, from TMDB

| | |
|---|---|
| Release / milestone | v0.2 (07 §5 row 24, brought forward by OD-29) |
| Priority, size | M; M, in five small pull requests (§5) |
| Lane, author | L4 server/companion (BE-1); TL for the contract; L1 (OPS) for the key's runbook step; L6 for About |
| Reviewer | The TL (security, contract); BE-2 for the matching |
| Design PR first? | Yes, with `US-72`: ADR-0024 §9 |
| Brief written by, date | TL, 2026-12-25 |
| Status | Design merged (#150). **The owner has the account and the key** (2026-12-25, O-34). PR 1, the contract, is merged (#154), and PR 2, the client, the match and the cache (#165). PR 3, the key's place, is merged (#163), and **its step E3 was run on 2026-12-25: the owner typed the key, and the staging says it is there** (§5). PR 5, About's notice, is merged (#188). PR 4, the passes, is merged (#187). PR 4's three points of review are merged (#196). PR 5b, the logo, is merged (#197); the owner said yes to the download on 2026-12-25. The first release that has it starts the passes |

## 1. Goal
"Films 2026, comedy" needs a genre and a year, and many lists give neither. TMDB has them. The home server asks it, with the owner's key, at any hour (OD-31), and puts the answers beside the titles of its indexes. No device ever asks it. Without a key everything works as before.

## 2. Acceptance criteria
**US-73 AC1 to AC6** (PRD §4, E4): only what is empty and only on a sure match (AC1); only a title, its year or its TMDB number leaves the house (AC2); nothing without a key, all deleted when it is taken away (AC3); nothing kept over 6 months, nothing on a device (AC4); one request at a time, at any hour for the first pass and at night afterwards, giving way to a build (AC5, OD-31); logo and notice in About (AC6).

## 3. Contracts and types
- **Contract, PR 1:** `ItemSummary.tmdbId?: number`, from the `tmdb` field of the film and series lists, filled for `role: 'server'` only, as `genre` is. On a device it isn't read, kept or sent.
  - *What counts:* a whole number from 1 to 2,147,483,647 (TMDB's own type), as a number or as its digits. `""`, `null`, `0` and `"0"` are "none"; so is anything else: a fraction, a word, an address, IMDb's `tt…`. It says nothing without the item's `kind`: TMDB counts films and series apart. Nobody has checked it: the match below does.
  - *In the rows file, for PR 4:* a list of numbers more beside the facts, four bytes a title before gzip, 0 for none, under a name of its own in the header. Not a place in the item's row, which is sent to devices as it is. **Not one of `FACT_LISTS` either:** a file without one of those counts as broken and is removed, and the open index would keep it in memory by day. A build that doesn't know the name passes over it (`DESIGN.md` §5, N4), so the format stays 2; in a file made before, the numbers are "not known" until its next build.
- **The requests** (TMDB's API version 3; the names of the fields and parameters as in its public documentation, read on 2026-12-25 for PR 2):

| When | Request | Used from the answer |
|---|---|---|
| The provider gives a number | `GET /3/movie/{id}?append_to_response=translations` | `title`, `original_title`, `translations.translations[].data.title`; `release_date`, `genres[].id`, `vote_average`, `vote_count` |
| | `GET /3/tv/{id}?append_to_response=translations` | The same, but `name`, `original_name`, `data.name` and `first_air_date` |
| Else a title and a year | `GET /3/search/movie?query=…&primary_release_year=…&language=…` | `total_pages`; of each of `results`: `title`, `original_title`, `release_date`, `genre_ids`, `vote_average`, `vote_count` |
| | `GET /3/search/tv?query=…&first_air_date_year=…&language=…` | The same, but `name`, `original_name` and `first_air_date` |

  - *Corrected:* a series has a `name`, not a `title`; and a film is asked for with `primary_release_year`, not `year`. A series' `year` looks at every episode's date, says the documentation; a film's isn't explained there, and TMDB's forum says that it looks at every release, discs too. That is more films, so more second pages.
  - The key goes in `Authorization: Bearer …`, never in the address, so it can't be in a log line.
  - TMDB's genre numbers are in its documentation too (the pages of `GET /3/genre/movie/list` and `/tv/list`), and so in our table. PR 4 still compares them with these two requests before its first title, and logs how many differ.
  - A 429 is documented, a `Retry-After` isn't. When there is one the client waits as it says, a day at most; else 10 s.
- **The language of a title.** The search looks at the original, the translated and the alternative titles, says the documentation. But each result has two titles only: the original one, and the one in the `language` asked. The match compares these two, so without the right `language` an American film with its Arabic or its French title is found and not recognised. How the language is known:
  1. Arabic letters: `ar-SA`, whatever the list says.
  2. Else what the title's own name says (`FR - …`, `VF`), else its list: `fr-FR` or `en-US`. "Arabic" says nothing here: a title in Latin letters in an Arabic list is a foreign film's, or a name spelled out.
  3. *Not known* (neither of the two, or both): English first. When that answer has a film of the year with other words, French too, and ours has to be the only one in both. So one request, sometimes two.

  With a number none of this is needed: the translations bring every language.
- **A sure match.** That a number exists proves nothing: nearly every small one does.
  - *With the provider's number:* the title, the original title or one of the translations has the same words (`titleFactsOf`, as US-71), **and** the year is the same when the provider gives one. Else nothing; the title isn't searched for either. *(Changed by [`CMP-08`](CMP-08.md): the year beside is accepted, and a number that isn't confirmed is followed by a search by name.)*
  - *Without a number:* a year is needed; the search has one page of results only (`total_pages`), and exactly one result has the same words **and** the same year. More than one page is a doubt. *(Changed by [`CMP-08`](CMP-08.md) §3.1: three pages are read; without a year, one single title of that name whose language agrees with the lists; Arabic names in any spelling; a series by the year of an episode, asked with `year`.)*
  - Any doubt: nothing, and that is remembered too. A failure (no answer, a 5xx, a wrong shape) is not "nothing", and isn't remembered.
- **What is kept,** one file an instance, numbers only, 16 bytes a title: a hash of the question, genre bits (`GENRE_IDS`), year, rating in tenths, a class of votes, the day, the state (found, nothing). No title in words, no account, no provider. *The question* is the kind, the words, the year, and the number or the languages: two films to which a list gives one number must not share its answer.
- **What it fills in the index file:** `TitleFacts.genres`, `years`, `ratings`, where they are 0. The file says which of its facts are TMDB's, and the day they were put in (§5, "When"). The order: the provider's own, the name of its category (US-72 PR 5), TMDB.
- **A rating counts** from 50 votes on; under it, none (a proposal, one number).

## 4. Doc sections that apply
ADR-0024 §9; ADR-0011 §1, §6 and the companion's `search-index/DESIGN.md` §5 (the file), §7 (memory), §8 (the provider, the outgoing guard); 06 §3.5 (settings and secrets), §4.8 (the firewall); US-58, US-59.

## 5. The pull requests, and the key
| PR | What | Lane | Waits for |
|---|---|---|---|
| 1 | The contract field, and the lists' number read on the server. **Merged (#154)** | TL, L2 BE-1 | Nothing |
| 2 | The client, the match and the cache, against a mock server written by hand: 401, 404, 429 with `Retry-After`, an answer that hangs, two equal titles, a change of year. **Merged (#165).** In `server/companion/src/modules/tmdb/`; nothing imports it yet, so the companion's bundle is the same | L4, BE-1 | 1 |
| 3 | **The key's place:** runbook step `E3` (the backup's exceptions, then the container), the command `salon-tmdb-key`, the setting `SALON_TMDB`, the state in `/api/v1/health` and Diagnostics | L1 OPS | **Merged (#163); E3 run on 2026-12-25** |
| 4 | The passes (OD-31): the queue, **at any hour for titles never asked about**, from 01:00 to 07:00 in the server's time zone for the facts to ask again; the facts written into the index files at the end of each stretch, an hour at most; the deletions; counts in the log. Also the genre numbers compared (§3), and the cache opened **and saved** every night, also when nothing is asked: that is what deletes at 180 days. **Merged (#187)** | L4, BE-1 | 2, 5 **and 5b, before its first request**; on staging 3 |
| 5 | About: the notice, what Salon asks and takes, TMDB's address as text, when the server says it has a key (`present`, or `refused`: what it gave before is in use). Nothing without one. **Merged (#188)** | L6 FE-2 | 3 |
| 5b | The logo's file, its hash in SEC-08 and ADR-0001's words, after the owner's yes: getting the file is a download. Its place is the end of the title's line in `film-database-card.tsx`. **The first pass (PR 4) waits for it,** as the terms ask for the logo and the notice; step E3 has been run, so the key is there already. **The file's name starts with `tmdb` (`tmdb-logo.svg`):** `pnpm build` looks for that image beside the notice's words, and the passes start with the first release that has both. It looks at the file's hash too, so a changed file starts nothing. **Merged (#197)** | L6, with `SEC-08`'s one file | 5; the owner's yes |

**At once, beside US-72's PR 1:** PR 1 and PR 3, which share no file with it or with each other. **Then PR 2,** beside US-72's PR 2a, then 5, 5b and 4. A pass before US-72's PR 6 is not lost: it fills the cache, and US-64's "Top rated" has more films already.

**The owner types the key once,** in their own terminal, after the orchestrator has run `E3` in a window:
```
ssh -t root@<pve-host> pct exec 110 -- /usr/local/sbin/salon-tmdb-key
```
- It asks for "API Read Access Token" and **shows nothing while it is pasted** (`read -rs`). The token is in no argument, so neither the shell's history nor the list of processes has it. `infra-push.sh` can't be used for this: it keeps a transcript and gives a step no input, on purpose.
- It checks the shape (three parts with a dot between them), asks TMDB once whether it is good (`GET /3/authentication`: 200 or 401, read in TMDB's documentation), with the header read from standard input, and says **"accepted"** or "refused", never the token. Refused, or no answer: what was there stays.
- It writes `/etc/salon/secrets/{prod,staging}/tmdb.token`, each root's and its instance's group's, 0640, turns `SALON_TMDB` to 1 in both settings files and restarts the instances. The companion gets the path only (`SALON_TMDB_TOKEN_FILE`), as for `index-hmac.key`.
- `salon-tmdb-key --remove` takes it away and deletes what came from TMDB, on both instances: the numbers and **every** index file (the command can't tell which hold some; a device that asks has its own built again). The key goes first, whatever the settings say, and each step says what it did. It turns `SALON_TMDB` to 0, so that taken away isn't lost. No backup has them (below). `--check` says "accepted", "refused" or "missing".

**Out of the backups.** The nightly job keeps monthly copies for three months, so a fact of 180 days would live on in one after its six months, and after `--remove`. `E3`'s first half, on the host, sets `--exclude-path` on the job for the key, `/var/lib/salon/*/tmdb` and `/var/lib/salon/*/index`: all of it can be made or typed again. It puts a marked file in each place, makes one backup with the paths that the job gives back, and reads the archive. **The key can't be typed before that look has passed:** `E3b` and the command ask for the file that it leaves in the container, itself in no backup. Run again after a night, it looks into the job's own archive. No older copy has a key. A snapshot taken before a change lives a week at most (06 §6.1).

**A restore or a rebuild can't lose the key in silence.** With `SALON_TMDB=1`, the companion warns at each start as long as the file is missing, `/api/v1/health` says `tmdbKey: missing`, Diagnostics "Film database: Its key is missing on the home server", and `E3` ends with **STOP and the line above**, the first time too, and is run again after it. Nothing is deleted then but what has reached 180 days. A lost key costs five minutes: TMDB shows it again in the account's settings (UNVERIFIED). A refused one ends the pass ("When", below), and Diagnostics says "It refuses the home server's key": the words are there, `tmdbKey: refused` comes with PR 4, the first to ask.

**When (OD-31).** One pass at a time, whatever starts it.
- **It starts** when the companion starts, after a build, and every night at 01:00, with a key and an index. It asks about each title once at most.
- **It ends** when no title is left; or at five failures in a row, whatever they are (a 429, no answer, a 5xx, a wrong shape), 10 s apart at least so that a router that starts again doesn't end it, or a refused key. After a refused key, or when all five were TMDB's own "wait" (US-73 AC5), only 01:00 or a restart of the companion starts the next one, not a build; and 01:00 waits too when TMDB's own wait isn't over. *(Since `CMP-08`, 2027-01-01)* After five other failures the way to TMDB may be cut, and that isn't worth a day: the pass goes on by itself after 5 minutes, then 15, then each hour. Each try is one request, and the first answer makes the next pause 5 minutes again.
- **Asked again:** facts older than 150 days, from 01:00 to 07:00 only. *(CMP-08: they stay in the files until day 170 meanwhile.)*
- **A stretch** is an hour of a pass at most. At its end the cache is saved and the facts go into the index files. The cache is saved too when a build pauses the pass, and when the companion stops, which has 4 s: each deploy restarts it.
- **After a build, first of all,** what the cache knows goes into the new file, also when nothing is left to ask. Otherwise "Films 2026, comedy" would lose films with each build. PR 4 does it right after the build, as the first thing of a stretch: the build's worker has no memory to spare for the cache.
- **The 180 days:** the cache drops what is older each time it is read or written, every night at least, **also while the key is missing.** When a stretch breaks off or can't save, the main thread takes out what is too old, 64 KB at a time. An index file says which facts are TMDB's, title by title, and the day they were put in: a genre can't be read again from the provider's titles there, so without a mark an old fact couldn't be taken out. A fact older than 150 days doesn't go into a file, and a file whose facts were put there 29 days ago is written again at night. *(Since CMP-08, K13: 170 days, and 8.)*

**An index file written again, while it is in use** (`server/companion/src/modules/search-index/`, `index-files.ts` and `residents.ts`):
- An index in memory is replaced only when `builtAt` changes, and `builtAt` is also the index's age: with the hour of the writing in it, the next build would come too late. The file needs a second value.
- The file's modification time is its last use, which the 30 days of US-37 AC4 count from: the writing keeps it.
- `<indexId>.part` belongs to the build: the clean-up deletes it, and one found at the start counts as a crash. The writing has a name of its own, which the clean-up knows.
- A build may end meanwhile: the older file never takes the place of a newer one.
- A device that reads a list goes on by its place in it. New facts add titles above, so some may come twice, which the join takes as one; none that was there is lost.
- An entry that was empty isn't on the device's list (`core/app/smart/rails.ts`), and comes back when `builtAt` changes, so with the next build. That is enough: no new sign for it.

**By day somebody may be there.** Reading and writing an index file run outside the thread that answers, as a build does. That thread opens the new file itself, 29 to 84 ms measured, up to 295 on a busy machine, so what holds is the limits there are: an index opened again under 1 s, a search under 200 ms and a page under 100 ms at P95, measured during a pass (*done:* 10 ms, 2 ms, and 44 ms at most for an index opened again, on the build container; ADR-0011's amendment of 2026-12-25). **Memory:** a pass's worker is gone before a build's starts, since a build with searches has reached 296 MB of 300. *Measured:* a pass beside the indexes in memory takes 180 MB at most; what it leaves behind makes the build after it 24 MB larger, 237 instead of 213. Added to the 296, that would be above our 300, and below the 345 where the staging's unit begins to hold the process back: nobody has measured the three together.

**The order in a pass:** films of this year and the two before without a genre; the same for series; then every title that lacks something, newest added first, adult ones never; last, and at night, the facts older than 150 days. No list of what somebody opened is made or kept.

**The time:** the five accounts measured have 133,647 films and series (docs/09 §2.7). At 4 requests a second that is 9 h 17 at one request each, and twice that at two, day and night together; less for the titles that several accounts share and those that lack nothing. How many lack something: UNVERIFIED, the build's log says it since US-64 PR 1.

**As PR 4 built it:** `server/companion/src/modules/tmdb/` (`passes.ts` when, `stretch.ts` what, `run-stretch.ts` its worker) and `search-index/fill-file.ts`. **The notice and the logo are a condition in the code:** `pnpm build` looks for the notice's words and for an image whose name starts with `tmdb` in the web build of the same release, and without both the companion asks nothing, key or no key. **A mark of quality that is a word:** a title of TMDB's is compared with all its words, so `The Backup Plan` is never `The Plan`; a title of a list that may have a word too many (`It: …`) is known with it or without, and two films then are a doubt. **With `SALON_TMDB` 0 at a start,** the cache and the index files with TMDB's facts are deleted. A pass beside a household: `pnpm companion:films`.

**The files of PR 3:** `infra/runbook/v0.2/E3a-tmdb-backup.sh` (host) and `E3b-tmdb.sh` (container), step 11 (its by-hand archive leaves out the same), `infra/ct/salon/usr/local/sbin/salon-tmdb-key`, the two env templates, `infra/lib/env.sh`, `render.sh`, `local.env.example`, 06 §3.3, §3.5, §3.7, §3.8, §6.1, §8.1, §8.5 and §9 (GI-13), `config.ts`, `tmdb-key.ts` and the health's state in the companion (lent by L4), Diagnostics' line (lent by L6). Tests: `tools/salon-tmdb-key.test.ts`, `tools/runbook-e3.test.ts`.

**Must not touch:** the matcher, `core/domain/smart` but for reading `GENRE_IDS`, the player.

## 6. Dependencies
`CMP-03b`, `CMP-05` and US-64 PR 1 and 2, merged. The outgoing guard (`outbound.ts`): one fixed host, `api.themoviedb.org`, HTTPS only, no redirect followed. CT 110's firewall lets it out as it does the providers (06 §4.8); to check with `--check` in PR 3's window.

## 7. Test plan
- **Unit:** the match, on invented films: same title and another year, two films of one title and year, the second of them on page 2, a title in French whose original is English, an Arabic one, no year, a wrong number of the same year, a series' number on a film. The mapping of TMDB's genres to our 16: each of theirs goes to one of ours or to none, in a table.
- **The queue,** on a fake clock: a first pass starts at noon as at night, and after a build; facts to ask again wait for 01:00 and end at 07:00; two reasons to start give one pass; a build pauses it, with the cache saved; a 429 waits as told; five failures in a row, 10 s apart, end the pass, a build doesn't start it again, and a pause that grows or 01:00 does; a title that failed isn't asked again in the same pass; a stop in the middle of a stretch loses nothing; nothing older than 180 days is left, also after two months without the server.
- **The index file:** the facts are in it after an hour, and at once after a build; its age and its last use are the same; the build's `.part` is left alone; a build that ends during the writing wins; a list being read through loses no title; no fact of more than 180 days in it, also when no build works any more, and also without a key.
- **No setting:** no request, no file. **Taken away:** the cache and the index files that hold TMDB's facts are deleted, and built again when a device asks. **Missing:** no request, nothing deleted but what has reached 180 days, the state says so.
- **The command** (PR 3), in a shell test with a stand-in for `curl`: the token is in no output, no argument and no file but the two; refused, the old one stays; the modes and owners; a second run; `--remove`.
- **Privacy:** the mock server records every request: only the title, the year or the number, the language to answer in, `User-Agent: Salon` and the key are in it. No log line has a title or the key.
- **No TMDB content anywhere:** the mock's answers are written by hand for films that don't exist. No recorded answer, no picture, no real title in a test, a pull request or a chat: its terms exclude any use with an AI application, and agents write this code.

## 8. Budgets
- 4 requests a second at most (TMDB speaks of about 40), one at a time. An answer of 60 KB at most with the translations (UNVERIFIED) gives under 2 Mbit/s. By day it takes that from the household's line: PR 4 measures the size of an answer.
- Memory: the cache is in memory during a pass. *Measured* with as many titles as the five accounts have, 133,647: a file of 2.1 MB, 4.2 MB of memory, 0.3 s to open. With 400,000: 6.4 MB, 16.8 MB, 0.7 s. Nothing resident between two passes, or while an index is built.
- The client gives an answer up after 10 s, and one with more than 1 MB of text.
- A device: nothing but the notice and the logo, in About's own chunk.

## 9. Privacy and safety notes
- Rule 2: the owner made the account and types the key. **Nobody asks for it, and nobody reads the file:** it never is in the repository, a log, a transcript or a chat. A key that was ever shown is replaced at TMDB.
- Rule 14: the line above is the owner's own, the one exception written in 06 §8.1: the owner alone types or removes the key. The orchestrator runs `E3` in an approved window; it asks the command's `--check`, which sends the key to TMDB, and its transcript has one word for each instance, "accepted", "refused" or "missing".
- Rule 12: no title in a log: counts, times and codes only.
- **The logo is one image more in the build:** SEC-08 has to allow that one file by its hash, and ADR-0001 item 1 says "images other than the app's own icons". OD-29 item 3 allows it; its words are AM-66. It is smaller than Salon's own mark.
- The notice, word for word: "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB."

## 10. Out of scope
Pictures, plots, cast, similar films, trailers, French titles (07 §6.2 row 3); TMDB's own lists of a year (`/discover`); a wrong match corrected by hand; the Live programmes; TMDB on a device.

## 11. Open points
- **Done on 2026-12-25, in the owner's window:** `E3a` (its archive made by hand has none of the three marked files), `E3b` with its STOP, the owner's line, `E3b` again: the companion of the staging says `tmdbKey: present`. So `pct exec` gives the command a terminal through `ssh -t`.
- **Done on 2026-12-26 at 09:13:** `E3a` once more, on the archive that the night's own run made: neither the key, nor TMDB's data, nor the indexes are in it, `exit=0` (06 §9, GI-13).
- **Waits for the owner's word:** `E3b` again after `CHORE-E3-21` (#193), which brings the corrected `salon-tmdb-key`. Not done.
- **Read in the public documentation** (2026-12-25), no longer from memory: the fields and parameters of §3, the genre numbers, and the request that says whether a key is good, `GET /3/authentication` (200, or 401).
- **UNVERIFIED:** how many titles come with a number, and in how many it is the title's own (PR 4's log can count both); the share of titles without a genre or a year; how many matches a title and a year give, above all for Arabic titles; how many titles need the second language; that the search finds a translated title whatever the `language` (the documentation says it, nobody tried it), and what a result has when a film has no title in that language; that most Arabic titles are under `ar-SA` (the documentation has `ar-AE` too); the size of an answer; that a household's player with a public repository counts as non-commercial: we read the terms so, nobody asked TMDB.
