# Films and series by language and by year, on the device (`CMP-08` PR 6)

Made for the screens of [05 §4.7.1](../../../../../../docs/05-ux-design.md) (`UI-22`), by [ADR-0024](../../../../../../docs/adr/0024-salon-categories.md) §1.1 to §1.3, §2 and §6.1. The shapes are in [types.ts](types.ts). Live TV and the rail of US-72 don't change.

## 1. How a screen uses it
```ts
const visit = originRails.movie.open(placeLeftLast);   // one a kind: createOriginRails('movie', deps)
visit.state;                                           // asking | today (+ isAway) | ready (+ rail)
visit.hold(entry.id);  visit.enter('ar/egypt');  visit.filter({ ...NO_FILTERS, ratingMin: 7 });
const cards = salonEntryTitles.open(rail.open.opens);  // the reader of US-72: same state, hold, settle, retry
cardsOf(cards.state.get(), rail);                      // { count, isWhole }: "38 films", or "120 films and more"
```
- `today`: the screen opens `SalonRails` as before (with one saved account, the provider's categories), and nothing changes until the section is opened again.
- **When `rail.open.opens` is another object, the screen gives it to the cards:** `update` when `place`, `row` and `filters` are the same (an account has joined), `open` else.
- **The words are the screen's:** the service gives `place`, `row` and the filters as data, no name and no number beside a row. The row Filters, Favourites, the household's own filters (US-64) and Provider's categories are the screen's rows too.

## 2. What decides which rail
| At the opening | The state |
|---|---|
| The home server doesn't say `titleOrigins` | `today` at once |
| It isn't known yet, or no account has an index | `today` at once; but `asking` on a device that had the years last time |
| The answers of this session are there | `ready` at once, whole. Each index is asked again behind it, and what is new is for the next opening |
| The last round found nothing sorted | `today` at once, asked again behind it |
| Else | `asking` until one sorted index has answered (`ready`), all have without one (`today`), or 3 s have gone by (`today`; 1 s on a device that never had the years, or when nobody answered the last time) |

That this device had the years is one yes or no that it keeps over a start. Nothing else is kept: what the film database says stays in memory (ADR-0024 §9).

## 3. One round of questions
- One `shelves` an index, **four at once,** the search's own limit (`SEARCH_LIMITS.accountsAtOnce`), once that account's lists are known: without them nobody can say what it hides. Accounts of the same lists are asked once (§5.1 of the ADR); two that gave equal shelves to one question are such accounts.
- **Without an index, a 404, a failure, or 3 s of silence:** the account joins by the names of its lists (`originOfList`, in a part that loads only then, 25 ms at a time). After a silence nobody else is asked in that round: it is one server.
- By a name one knows the language, the countries, the years that it says, and the genre: so such an account has nothing under Best rated and Year not known, nothing with a rating asked, and its lists come after the others' titles.
- At the opening rows only come, each in its place of the table. **After a change of filters they stay until all have answered,** then change once. What the household hides is asked again in the same way.
- A row that is held never leaves, and has `isEmpty` when nothing is in it.

## 4. The cards (the second pull request)
The reader of US-72 (`../entry-titles.ts`) with the question of the rail: no list beside it, by `order: 'top'` for Best rated and the Top 500. There 500 cards make it whole; elsewhere 2,000 are the most (`rest: 'over'`, "the older ones are under their years"). The scores stay in the list that puts the pages in order. While the home server may answer, the lists are never read in its place: when nobody answers, the state is `failed`.

Two pages of two writings (`builtAt`, `filledAt`): that index is asked again from the start, as far as it had come; what it gave already is passed over and the rest goes to the end. The entry isn't whole meanwhile.

`isWhole`: every page of every account that is asked was read, and nobody is there by names, unless it is All years without a filter, whose lists were all read.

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
- twenty accounts: the time of our own code

*The cards (`origin-titles.test.ts`):* each title once over the accounts; the Top 500 by its scores, 500 cards at most (B11); `isWhole` (B12); another writing between two pages; an index that is silent; the lists of an account without one; more than 2,000 cards.
