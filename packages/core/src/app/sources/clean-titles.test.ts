// Clean titles and the matcher (US-29b; ADR-0020 §2.2): one film written differently on two accounts
// is still found, or not found, as it was before films and series had a clean title, whether the
// origin comes from a list or from the library (Continue watching, Favourites). The matcher reads
// the raw name; `readItem` keeps it, and a library record keeps it beside its title. Invented names
// only (clean-title.names.ts); placeholders only (AGENTS.md rule 2).
import { describe, expect, it } from 'vitest';
import {
  compareItems,
  itemFactsOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemMatchFacts,
  type ItemSummary,
  type LangTag,
  type MatchLevel,
} from '../../domain/index.ts';
import { NAME_CASES } from '../../domain/text/clean-title.names.ts';
import { readItem } from '../../sources/xtream/lists.ts';
import { cleanSnapshot } from '../library/records.ts';
import { itemOfRecord } from '../library/record-item.ts';
import { librarySnapshotOf } from '../library/snapshot.ts';

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

/** The film a panel lists under `name`, with the year of its own field when it has one. */
function listed(name: string, given?: number): ItemSummary {
  const fields = { stream_id: 1, name, ...(given === undefined ? {} : { year: String(given) }) };
  const item = readItem('movie', fields, '1', ['USER', 'PASS']);
  if (item === null || item === undefined) throw new Error(`no item for ${name}`);
  return item;
}

/** The same film once saved, stored and read back: what Home and Favourites open it from. */
function saved(item: ItemSummary): ItemSummary {
  const record = librarySnapshotOf(LIBRARY, item);
  const snapshot = cleanSnapshot(record.snapshot);
  const back = snapshot === null ? null : itemOfRecord({ ...record, snapshot });
  if (back === null) throw new Error(`no item from the record of ${item.name}`);
  return back;
}

const levelOf = (a: ItemMatchFacts | null, b: ItemMatchFacts | null): MatchLevel | 'none' =>
  a === null || b === null ? 'none' : (compareItems(a, b) ?? 'none');

type Named = readonly [name: string, given?: number];

describe('a film written differently on two accounts', () => {
  it.each<[MatchLevel | 'none', Named, readonly LangTag[], Named, readonly LangTag[]]>([
    ['exact', ['FR - Umbrella Court (2019) 4K'], ['fr'], ['Umbrella Court', 2019], ['fr']],
    ['exact', ['Umbrella Court 2021 4K', 2021], [], ['Umbrella Court (2021) FHD'], []],
    ['exact', ['|FR| Umbrella Court - 2018', 2018], ['fr'], ['FR: UMBRELLA COURT 2018'], ['fr']],
    ['exact', ['AR | مظلة العم زعتر (2020)'], ['ar'], ['مظلة العم زعتر [2020] HD'], ['ar']],
    // Two languages of one film stay two (`differs`), one unknown year stays `likely`.
    ['differs', ['FR - Umbrella Court (2019)'], ['fr'], ['EN - Umbrella Court (2019)'], ['en']],
    ['differs', ['Umbrella Court (2019) VOSTFR'], [], ['Umbrella Court (2019)'], ['fr']],
    ['likely', ['FR - Umbrella Court'], ['fr'], ['Umbrella Court (2019)'], ['fr']],
    // Two films of one name, and a title that holds a year.
    ['none', ['Umbrella Court (1984)'], [], ['Umbrella Court (2019)'], []],
    ['exact', ['Larkhollow 2049 (2017)'], [], ['Larkhollow 2049', 2017], []],
    ['none', ['Larkhollow 2049', 2017], [], ['Larkhollow', 2017], []],
  ])('%s: %j in %j, %j in %j', (level, [a, yearA], tagsA, [b, yearB], tagsB) => {
    const mine = listed(a, yearA);
    const theirs = itemFactsOf(listed(b, yearB), tagsB);
    expect(levelOf(itemFactsOf(mine, tagsA), theirs)).toBe(level);
    expect(levelOf(itemFactsOf(saved(mine), tagsA), theirs)).toBe(level);
  });

  it('every pair of the test set matches as it did before clean titles', () => {
    const tagSets: readonly (readonly LangTag[])[] = [[], ['fr']];
    const works = NAME_CASES.filter(({ raw }) => raw.trim() !== '').map(({ raw, given }) => {
      const item = listed(raw, given);
      // Before US-29b: the raw name, and the year of the provider's own field alone.
      const before = {
        kind: item.kind,
        name: raw,
        ...(given === undefined ? {} : { year: given }),
      };
      const factsOf = (it: Parameters<typeof itemFactsOf>[0]): (ItemMatchFacts | null)[] =>
        tagSets.map((tags) => itemFactsOf(it, tags));
      return { raw, before: factsOf(before), now: factsOf(item), saved: factsOf(saved(item)) };
    });
    expect(works.length).toBeGreaterThan(250);
    const changed: string[] = [];
    let compared = 0;
    for (const a of works) {
      for (const b of works) {
        for (const [i] of tagSets.entries()) {
          for (const [j] of tagSets.entries()) {
            const level = levelOf(a.before[i] ?? null, b.before[j] ?? null);
            compared += 1;
            for (const mine of [a.now, a.saved]) {
              const now = levelOf(mine[i] ?? null, b.now[j] ?? null);
              if (now !== level) changed.push(`${a.raw} / ${b.raw}: ${level} -> ${now}`);
            }
          }
        }
      }
    }
    expect(changed.slice(0, 10)).toEqual([]);
    expect(compared).toBe(works.length ** 2 * 4);
  });
});
