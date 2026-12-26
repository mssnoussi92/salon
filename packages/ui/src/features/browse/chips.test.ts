// The language chips of a list and of one item (US-29a; PRD US-29 AC2; 05 §4.18): the union of the
// item's categories' tags in CORE-18a's order, Dub AR over AR, `other` none; a category's own grid
// leaves off what the category says; Favourites' saved tags; one entry per set of categories; the
// marks a clean title took off its name, with either (US-29b).
// Across the accounts, a card has those of all its copies (US-71). Placeholder categories only.
import type { AccountItem, TitleCard } from '@salon/core/app';
import type { Category, ItemSummary, LangTag } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { cardChips, chipsOfTags, itemTags, listChips, NO_CHIPS, tagIndexOf } from './chips.ts';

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

const film = (id: string, ...categoryIds: string[]): ItemSummary => ({
  kind: 'movie',
  id,
  categoryIds,
  name: `Film ${id}`,
  title: `Film ${id}`,
});

/** The same film under a raw name, its marks taken off its title. */
const marked = (name: string, id: string, ...categoryIds: string[]): ItemSummary => ({
  ...film(id, ...categoryIds),
  name,
});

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
    const saved = new Map<string, readonly LangTag[]>([['a', ['ar', 'sub']]]);
    const chips = listChips(INDEX, [], saved);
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

  it('joins the marks of the item’s own name to its categories’ tags (US-29b)', () => {
    const chips = listChips(INDEX, ['fr']);
    // "Film a [مترجم]", "[subtitled]" in Arabic, in "FR | Action": Sub on its card, FR left off.
    expect(chips.card(marked('Film a [مترجم]', 'a', '1'))).toEqual(['SUB']);
    expect(chips.all(marked('Film a [مترجم]', 'a', '1'))).toEqual(['FR', 'SUB']);
    // The name says what the category says: nothing more on the card.
    expect(chips.card(marked('FR - Film b', 'b', '1'))).toEqual([]);
    // The next film of the category has no mark of its own.
    expect(chips.all(film('c', '1'))).toEqual(['FR']);
    // A category the classifier isn't sure of: the name alone.
    expect(chips.card(marked('Film d [مترجم]', 'd', '4'))).toEqual(['SUB']);
    // MULTI and 4K are tags, not chips.
    expect(chips.card(marked('Film e MULTI 4K', 'e', '4'))).toEqual([]);
  });

  it('and to the tags a favourite saved, which don’t take their place', () => {
    const chips = listChips(INDEX, [], new Map([['a', ['fr']]]));
    expect(chips.card(marked('Film a [مترجم]', 'a', '3'))).toEqual(['FR', 'SUB']);
  });

  it('works out each set of categories and marks once', () => {
    const chips = listChips(INDEX, ['fr']);
    const first = chips.all(marked('Film a [مترجم]', 'a', '1'));
    expect(chips.all(marked('Film b [مترجم]', 'b', '1'))).toBe(first);
  });

  it('no chips before a category is chosen', () => {
    expect(NO_CHIPS.card(film('a', '1'))).toEqual([]);
    expect(NO_CHIPS.all(film('a', '1'))).toEqual([]);
  });
});

describe('a card’s chips across the accounts (US-71 AC4)', () => {
  const tags: Readonly<Record<string, readonly LangTag[]>> = { a: ['fr'], b: ['ar', 'fr'], c: [] };
  const card = (...copies: readonly (readonly [string, ItemSummary])[]): TitleCard => {
    const sources = copies.map(
      ([accountId, item]) => ({ accountId, item }) as unknown as AccountItem,
    );
    return { key: 'film', sources: sources as unknown as TitleCard['sources'] };
  };
  const chipsOf = (cards: readonly TitleCard[], shared?: readonly LangTag[]) =>
    cardChips(
      (item) => cards.find(({ sources: [first] }) => first.item === item),
      ({ accountId }) => tags[accountId] ?? [],
      shared,
    );

  it('those of every copy, by its own account and its own name (US-29b)', () => {
    const [mine, named] = [film('7', '1'), film('9', '1')];
    const chips = chipsOf([
      card(['a', mine], ['b', film('7', '1')]),
      card(['a', named], ['c', marked('Film 9 [مترجم]', '9', '1')]),
    ]);
    expect(chips.all(mine)).toEqual(['FR', 'AR']);
    expect(chips.all(named)).toEqual(['FR', 'SUB']);
    // Worked out once for a card.
    expect(chips.all(mine)).toBe(chips.all(mine));
    expect(chips.card(mine)).toBe(chips.all(mine));
  });

  it('without what every account’s category says, on the card alone', () => {
    const item = film('7', '1');
    const chips = chipsOf([card(['a', item], ['b', film('7', '1')])], ['fr']);
    expect(chips.card(item)).toEqual(['AR']);
    expect(chips.all(item)).toEqual(['FR', 'AR']);
  });

  it('none for a film that is on no card', () => {
    expect(chipsOf([]).all(film('10', '1'))).toEqual([]);
  });
});
