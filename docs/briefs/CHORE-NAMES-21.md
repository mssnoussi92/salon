# CHORE-NAMES-21: A channel's quality is no part of its name

| | |
|---|---|
| Release / milestone | v0.2 |
| Priority, size | S; S |
| Lane, author | L3 `core/domain/matching`, BE-2 |
| Reviewer | A different agent |
| Design PR first? | no: data and pure functions, no contract |
| Brief written by, date | BE-2 for the orchestrator, 2027-01-02 |
| Status | In review |

## 1. Goal
The owner: make the search for a channel less strict by taking away the quality (4K, 1080, FHD, HD), because it is the same channel. `MATCH_RULES` already took most of them off. It missed the letters that providers raise (`ᴴᴰ`), numbers alone, two words and `RAW`.

## 2. Acceptance criteria (the orchestrator's, as checks)
1. **For a channel, all of these give the key of `Channel A`:** raised letters and their like (`ᴴᴰ`, `ᶠᴴᴰ`, `⁴ᴷ`, `ᴿᴬᵂ`, `⁶⁰ᶠᵖˢ`, `ʜᴅ`), read as plain letters and not listed one by one; `1080`, `2160`, `3840`, `3840p`, `480p`, `576p`, `720i`; `FULL HD`, `ULTRA HD`, `SUPER HD`, `60 FPS`, `H.264`, `H.265`; `RAW`, `LQ`, `HQ`, `LOW` as the last word or beside another quality word; `480`, `576` and `720` only beside one (`720 HD`, `HD 720`). Alone, those three stay in the name: `Event 480` and `Event 720` are two channels, and one must never replace the other (the orchestrator, 2027-01-02).
2. **Films and series** take only the raised letters and the two words with HD.
3. **Another channel stays one:** `Channel A 1` and `2`, `+1`, a country or a language, `VIP`, `Kids`. `Channel A HD 2` is `channel a 2`. A name that is only a quality (`4K`, `HD 1080`) has no key.
4. Data with its `dataVersion` (3), a fixture for each.

## 3. Contracts and types
None. `MatchRules` (L3's own) gains `qualityPairs` and `live`.

## 4. Doc sections that apply
ADR-0020 §2.2 item 1 (amended here, AM-86), §4.6 (the rows), §13 (the cards).

## 5. Files and lane
`core/domain/matching/{rules,types,item-facts}.ts`. `withPlainMarks` moves from `domain/salon/read.ts` to `domain/language/plain-letters.ts`, unchanged, so that both read it. `core/app/sources/{by-title,finder}.ts`: what an index is asked.

## 6. What changes where the keys are read
- **A row of grouped Live TV:** more of them meet. Two qualities of one account are two sources of one row; the row has the first one's name and number, and its list has them all.
- **The sources of a channel that fails:** more copies are found in a category of the same name; `CORE-21c` does the same in the whole account.
- **The cards of films and series:** the same, but for a title that keeps raised letters (`Larkhollow ᴴᴰ`, which the clean title doesn't take off): it now shares the card of `Larkhollow`, and `Larkhollow²` shares that of `Larkhollow 2`, no longer that of `Larkhollow`.
- **The categories' keys** use none of these words (§2.1): nothing changes. Nor does the reading of their themes, so no stored list is read again.
- **The home server's index** is asked for a channel's key, which doesn't hold its quality any more: `Brivo Tena ᴴᴰ` finds `Brivo Tena 1080`, and the other way round. Its own words stay as they are written (`ᴴᴰ` is not `hd` there), so **no index is written again**. What a person types in Search is compared with those words: `brivo tena hd` doesn't find `Brivo Tena ᴴᴰ`, as today.
- **So the index is asked only the key's words that it has:** the key of `Larkhollow³` is `larkhollow 3`, and its own index holds `larkhollow³`, where the word `3` finds nothing. The question is `larkhollow`, and the match rules choose among the answers. A name that is all in such letters is asked plain: it finds the plain copies, and the account stays "in part", because a copy written like it isn't found.
- **Speed:** a key takes longer to make, 1.4 times for plain names and 1.6 for a mixed list (14,000 names: 127 ms before, 199 after, on the busy laptop). A name without a word that needs a second look takes a short path.

## 7. Test plan
`channel-quality.test.ts` (a row for each), `grouping.test.ts` (no source is lost), `engine.test.ts` (the home server's own matcher, asked by the key), `finder.by-title.test.ts` (the question for a film with a raised sign).

## 8. Budgets
First download ≤ 150 KB: `itemFactsOf` is in it, and now brings `plain-letters.ts` along.

## 9. Privacy and safety notes
Invented names only. Nothing is logged.

## 10. Out of scope
The normaliser (ADR-0019 §7), so Search and the clean titles: a change there writes every index again.

## 11. Open points
- A channel whose own name ends on `Raw` or `Low`, or holds such a number (`Example Radio 1080`), now meets the one without it. None is known: UNVERIFIED with the owner's lists.
- `Super HD` or `Ultra HD` alone may be a film or a channel called `Super` or `Ultra`: the first word stays when nothing else is left.
