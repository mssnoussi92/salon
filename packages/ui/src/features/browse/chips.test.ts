// The language chips of a list and of one item (US-29a; PRD US-29 AC2; 05 §4.18): the union of the
// item's categories' tags in CORE-18a's order, Dub AR over AR, `other` none; a category's own grid
// leaves off what the category says; Favourites' saved tags; one entry per set of categories.
// Under All accounts, Favourites goes by the item and its own account. Placeholder categories only.
import type { AccountItem } from '@salon/core/app';
import type { Category, LangTag } from '@salon/core/domain';
import { describe, expect, it, vi } from 'vitest';
import { chipsOfTags, favouriteChips, itemTags, listChips, NO_CHIPS, tagIndexOf } from './chips.ts';

const category = (id: string, langTags: readonly LangTag[]): Category => ({
  kind: 'movie',
  id,
  name: `Category ${id}`,
  order: Number(id),
  adult: false,
  langTags,
});

const INDEX = tagIndexOf([
  category('1', ['fr']),
  category('2', ['sub']),
  category('3', ['ar', 'dub-ar']),
  category('4', []),
  category('5', ['other']),
  category('6', ['en', 'sub']),
]);

const film = (id: string, ...categoryIds: string[]) => ({ id, categoryIds });

describe('the index and an item’s tags', () => {
  it('keeps the tagged categories only, and nothing before the categories are known', () => {
    expect([...INDEX.keys()]).toEqual(['1', '2', '3', '5', '6']);
    expect(tagIndexOf(null).size).toBe(0);
    expect(tagIndexOf([category('4', [])]).size).toBe(0);
  });

  it('joins the tags of every category the item is in', () => {
    expect(itemTags(INDEX, ['1'])).toEqual(['fr']);
    expect(itemTags(INDEX, ['1', '2', '9'])).toEqual(['fr', 'sub']);
    expect(itemTags(INDEX, ['4'])).toEqual([]);
    expect(itemTags(INDEX, [])).toEqual([]);
  });

  it('words the tags in the fixed order, Dub AR over AR, and no chip for another language', () => {
    expect(chipsOfTags(['sub', 'en', 'fr', 'sub'])).toEqual(['FR', 'EN', 'SUB']);
    expect(chipsOfTags(['dub-ar', 'ar'])).toEqual(['DUB_AR']);
    expect(chipsOfTags(['other'])).toEqual([]);
    expect(chipsOfTags([])).toEqual([]);
  });
});

describe('a list’s chips (05 §4.18)', () => {
  it('in a category’s own grid, leaves off the chips the whole category shares', () => {
    const chips = listChips(INDEX, ['fr']);
    // "FR | Action": every film is French; the one also in a subtitled category says Sub.
    expect(chips.card(film('a', '1'))).toEqual([]);
    expect(chips.card(film('b', '1', '2'))).toEqual(['SUB']);
    expect(chips.all(film('b', '1', '2'))).toEqual(['FR', 'SUB']);
  });

  it('leaves Dub AR off in a dubbed category, and keeps it in an Arabic one', () => {
    expect(listChips(INDEX, ['ar', 'dub-ar']).card(film('a', '3'))).toEqual([]);
    expect(listChips(INDEX, ['dub-ar']).card(film('a', '3'))).toEqual([]);
    expect(listChips(INDEX, ['ar']).card(film('a', '3'))).toEqual(['DUB_AR']);
  });

  it('a category with no tag (not sure) leaves nothing off', () => {
    const chips = listChips(INDEX, []);
    expect(chips.card(film('a', '4', '6'))).toEqual(['EN', 'SUB']);
    expect(chips.card(film('b', '4'))).toEqual([]);
  });

  it('Favourites: every chip, from the tags the record saved, else from its categories', () => {
    const own = new Map<string, readonly LangTag[]>([['a', ['ar', 'sub']]]);
    const chips = listChips(INDEX, [], own);
    expect(chips.card(film('a', '1'))).toEqual(['AR', 'SUB']);
    expect(chips.all(film('a', '1'))).toEqual(['AR', 'SUB']);
    expect(chips.card(film('b', '1', '6'))).toEqual(['FR', 'EN', 'SUB']);
  });

  it('works out each set of categories once: the same answer for every item in it', () => {
    const chips = listChips(INDEX, ['fr']);
    const first = chips.all(film('a', '1', '2'));
    expect(chips.all(film('b', '1', '2'))).toBe(first);
    expect(chips.card(film('c', '1', '2'))).toBe(chips.card(film('a', '1', '2')));
    // Nothing left off: the card's chips are the same array as all of them.
    const mixed = listChips(INDEX, []);
    expect(mixed.card(film('a', '6'))).toBe(mixed.all(film('a', '6')));
  });

  it('no chips before a category is chosen', () => {
    expect(NO_CHIPS.card(film('a', '1'))).toEqual([]);
    expect(NO_CHIPS.all(film('a', '1'))).toEqual([]);
  });
});

describe('Favourites’ chips across the accounts (US-69; ADR-0020 §11.1)', () => {
  it('two films with one ID: each its record’s tags, else its categories’ in its own account', () => {
    const [mine, theirs, tagged, stranger] = [
      film('7', '1'),
      film('7', '1'),
      film('8', '1'),
      film('9', '1'),
    ];
    const at = (accountId: string, langHint: readonly LangTag[] = []) =>
      ({ accountId, langHint }) as unknown as AccountItem;
    const tagsOf = vi.fn((id: AccountItem['accountId']) =>
      tagIndexOf([category('1', [id === at('b').accountId ? 'ar' : 'fr'])]),
    );
    const chips = favouriteChips(
      new Map([
        [mine, at('a')],
        [theirs, at('b')],
        [tagged, at('b', ['en', 'sub'])],
      ]),
      tagsOf,
    );
    expect(chips.card(mine)).toEqual(['FR']);
    expect(chips.card(theirs)).toEqual(['AR']);
    expect(chips.all(tagged)).toEqual(['EN', 'SUB']);
    // One no longer a favourite: none, for the moment it is still on screen.
    expect(chips.card(stranger)).toEqual([]);
    expect(chips.all(theirs)).toBe(chips.card(theirs));
    expect(tagsOf).toHaveBeenCalledTimes(2);
  });
});
