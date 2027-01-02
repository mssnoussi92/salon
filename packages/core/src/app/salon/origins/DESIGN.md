# Films and series by language and by year, on the device (`CMP-08` PR 6)

Made for the screens of [05 §4.7.1](../../../../../../docs/05-ux-design.md) (`UI-22`), by [ADR-0024](../../../../../../docs/adr/0024-salon-categories.md) §1.1 to §1.3, §2 and §6.1. The shapes are in [types.ts](types.ts). Live TV and the rail of US-72 don't change.

## 1. How a screen uses it
```ts
const { origins, titles, across } = await salonTitles(true); // the root's part; `true`: with one saved account too
const visit = origins.rails.movie.open(placeLeftLast);
visit.state;                                           // asking | today (+ isAway) | ready (+ rail)
visit.hold(entry.id);  visit.enter('ar/egypt');  visit.filter({ ...NO_FILTERS, ratingMin: 7 });
const cards = titles.open(rail.open.opens);            // the reader of US-72: same state, hold, settle, retry
origins.cardsOf(cards.state.get(), rail);              // { count, isWhole }: "38 films", or "120 films and more"
```
- **`ready` always has an open entry,** and `entries` is never empty. An entry that didn't change is the same object, and so is its `opens`. `hold`, `enter` and `filter` change the state before they return.
- **Coming back to the section is an opening:** which rail it has is decided again. The filters are still on.
- `today`: the screen opens `SalonRails` as before (with one saved account, the provider's categories), and nothing changes until the section is opened again.
- **When `rail.open.opens` is another object, the screen gives it to the cards:** `update` when `place`, `row` and `filters` are the same (an account has joined, or the lists of a row have come), `open` else.
- **A row that only lists' names make (Ramadan, 4K), opened before they are known,** has `opens.awaits`: its cards are loading and nothing is asked, never the whole language under its name. Its lists come by `update`. When they can't be known the cards have failed, and `visit.retry()` asks again.
- **The words are the screen's:** the service gives `place`, `row` and the filters as data, no name and no number beside a row. The row Filters, Favourites, the household's own filters (US-64) and Provider's categories are the screen's rows too.

## 2. What decides which rail
| At the opening | The state |
|---|---|
| The home server doesn't say `titleOrigins` | `today` at once |
| No account has an index | `today` at once |
| What it offers isn't known yet | `today` at once; but `asking` on a device that had the years last time |
| The answers of this session are there | `ready` at once, whole. Each index is asked again behind it, and what is new is for the next opening |
| Nobody answered the last round | What was known before isn't shown: `asking`, for 1 s |
| The last round found nothing sorted | `today` at once, asked again behind it |
| Else | `asking` until one sorted index has answered (`ready`), all have without one (`today`), or 3 s have gone by (`today`; 1 s on a device that never had the years, or when nobody answered the last time) |

That this device had the years is one yes or no that it keeps over a start. Nothing else is kept: what the film database says stays in memory (ADR-0024 §9).

## 3. One round of questions
- One `shelves` an index, **four at once,** the search's own limit (`SEARCH_LIMITS.accountsAtOnce`), once that account's lists are known: without them nobody can say what it hides. Accounts of the same lists are asked once (§5.1 of the ADR); two that gave equal shelves to one question are such accounts.
- **Without an index, a 404, a failure, or 3 s of silence:** the account joins by the names of its lists (`originOfList`, in a part that loads only then, 25 ms at a time). After a silence nobody else is asked in that round: it is one server.
- By a name one knows the language, the countries, the years that it says, and the genre: so such an account has nothing under Best rated and Year not known, nothing with a rating asked, and its lists come after the others' titles.
- At the opening rows only come, each in its place of the table. The place and the row that the section opens with stay until all have answered; then one without a title gives way: to All years, or to the household's first language that has a title.
- **Subtitled and Dubbed have a question of their own,** asked when one opens them: All years is there at once, the years come around it.
- **After a change of filters they stay until all have answered,** then change once. What the household hides is asked again in the same way. When nobody answers, they stay for good, and `isAway` says so.
- From a row that only lists' names make (Ramadan, 4K), a filter opens All years: no name says a rating.
- A row that is held never leaves, and has `isEmpty` when nothing is in it. **But what the household switched off is gone at once,** held or remembered, before anybody answers: the adult entry when no library that takes part shows adult titles, and an entry that was taken off the rail. All years of the same place is open then. While a library's choices are being read, it shows none.
- **An account joins or leaves while the section is open:** the rail stays on the screen as long as an account whose years are on it takes part. The newcomer is asked and adds its rows, one that left takes its own along. Else which rail it is is decided anew; but today's rail, once it is there, stays until the next opening.
- A refusal that isn't a 404 is one account's fault: it joins by its lists' names. When every index refuses a change of filters, the rail stays as it was and `isAway` says so, as after a silence. `isAway` ends when somebody answers, not by what is known from before.

## 4. The cards (the second pull request)
The reader of US-72 (`../entry-titles.ts`) with the question of the rail: no list beside it, by `order: 'top'` for Best rated and the Top 500. There 500 cards make it whole, once every index that was asked has answered; elsewhere 2,000 are the most (`rest: 'over'`, "the older ones are under their years"). The scores stay in the list that puts the pages in order. While the home server may answer, the lists are never read in its place: when nobody answers, the state is `failed`.

**Who is asked about a row:** the indexes that have a title in it, by their shelves for the filters that are on (`OriginRails.hasTitles`); all of them until those are there. With 22 accounts a row that the focus rests on would else be 22 questions. Who was asked stays asked while the entry is kept, so nothing is asked twice when the rail learns more. What an index said is believed for ten minutes: the film database goes over it without a build, and the section may have been left for hours. An account that the rail has by its lists' names now is asked. When nobody has a title, one index is asked and says that the row is empty; when it doesn't answer, the row is empty all the same, with its note.

**Asked too often (429):** nothing has failed. The cards stay, `rest` is `coming` (or the state `loading`), no note comes, and the same question is sent again by itself after `Retry-After`: 5 s when there is none, a minute at most. Until then no question of any entry is sent (`../asked-often.ts`), and a row that was left asks no more. The rail's own questions are counted apart, 22 for an opening or a change of filters: a 429 to them is still "the home server doesn't answer".

**The Top 500 and Best rated are by rank:** once all have answered, the first card is the best one. A late title takes its place at once while nobody is among the cards; else it waits (`waiting`, and not whole) until `settle`. So the place that a screen says is right as soon as the list is whole. **A title is there once, with one account too** (05 §4.7.1): its copies in HD and 4K are one card, the first in the index's order; in every other entry with one account each copy is a card (US-71 AC12).

**What is there stays while somebody is asked again:** by Try again, or because an account with an index joins, also an entry that the lists opened or that has failed. No card goes or moves meanwhile, and what comes goes after them. `settle` puts them in order: the titles of the indexes, then the lists; in a long entry those that were read again go first, and the others stay below until they are read. The entry isn't whole while an index that gave nothing is asked again, and its note is back when it fails again. What the household hides is gone at once all the same.

Two pages of two writings (`builtAt`, `filledAt`): that index is asked again from the start, as far as it had come; what it gave already is passed over and the rest goes to the end. The entry isn't whole meanwhile.

`isWhole`: every page of every account that is asked was read, and nobody is there by names, unless it is All years of all languages without a filter, whose lists were all read. So with such an account an entry is never whole, for good: what says that more is coming is `reading.rest === 'coming'`, not `isWhole`.

## 5. Tests
*The rail (`origin-rails.test.ts`):*
- its rows are 05 §4.7.1's, in their order; a country has no themes; "All languages" has the Top 500 and no Best rated (B1)
- a place opens on the same year, else on All years; the years of Subtitled and Dubbed are asked for when one opens them (B2, B3)
- filters rule the whole rail, stay from place to place, are of one kind, and a new start has none (B7)
- a change of filters asks each index once, keeps the rows until all have answered, and the held one after (B8)
- the lists' own rows leave with a filter; "Available in" offers what has a title
- one of two sorted; no index; 404; 3 s of silence; none sorted; the server lost while open; nothing with these filters (B9)
- with one saved account; with one chosen of several
- accounts of the same lists are asked once; four questions at most are on their way
- what comes late adds rows and moves none; an answer of another writing is for the next opening
- what the household hides is asked again; adult lists and marked titles are in the adult entry alone
- no number of the home server's is in the state; nothing but a yes or no is stored (B11, B12)
- twenty accounts, ten without an index: one question an index

*What changes meanwhile (`origin-changes.test.ts`):*
- one that joins, comes back or leaves: the rail is never torn down, also while a filter is being answered
- adult titles switched off, while the section is open on them and since it was left: gone at once, at a new start too
- a row by lists' names before they are known: nothing asked, then its cards, or All years, or a failure that says so
- nobody answers: Try again asks, and the rail stays as it was; a filter that was refused and is taken off asks too
- 30 random steps, by seed: the open row is on the rail, none is there twice, nothing switched off shows

*Who is late, joins or is asked again (`origin-late.test.ts`):*
- the best are in order once all have answered, with the person among the cards or not, and beyond 500; never whole before
- with one account a title is among the best once, and each copy is a card elsewhere
- an index joins an entry that the lists opened, or that has failed
- Try again at the foot, an account that joins, a Back: no card less, none moves; what is hidden goes
- after Try again, back at the top: the newest first, also with more pages below; an index that was built meanwhile is asked; one that is silent again has its note back
- random steps, by seed, over all three; twenty accounts that come one after another: one first page each

*The cards (`origin-titles.test.ts`):* each title once over the accounts; the Top 500 by its scores, 500 cards at most (B11); `isWhole` (B12); another writing between two pages; an index that is silent; the lists of an account without one; more than 2,000 cards.

*Many accounts (`origin-many.test.ts`):* who is asked about each row, with and without a filter; who was asked before the rail knew; an empty row, also when the one that is asked is broken or silent; an answer of hours before; 429 with cards, without, at a second page, without `Retry-After`, and for a row that was left; 22 accounts and 40 rows in a minute, with 1,800 and with 600 a minute: no row fails.
