// What goes into a request and what comes out of an answer (CORE-16; DESIGN.md §7, §8; US-37 AC6,
// AC7; US-49 AC1).
import { describe, expect, it } from 'vitest';
import { SEARCH_LIMITS as COMPANION } from '../../schemas/index.ts';
import { accountOf } from '../sources/sources.test-support.ts';
import { exclusionsOf } from './exclusions.ts';
import { foundItemOf } from './found.ts';
import { SEARCH_LIMITS } from './limits.ts';
import { answering, category, hit } from './search.test-support.ts';

describe('what a household doesn’t want to see (US-37 AC6)', () => {
  const live = [category('live', '1'), category('live', '2')];
  const movie = [category('movie', '1'), category('movie', '2', true)];

  it('is left out kind by kind: the same ID is another category in another list', () => {
    const request = exclusionsOf({ live, movie, series: [] }, (kind, { id, adult }) =>
      kind === 'live' ? id === '2' : !adult,
    );
    expect(request).toEqual({
      kinds: ['live', 'movie', 'series'],
      excludeCategoryIds: { live: ['1'], movie: ['2'] },
    });
  });

  it('a kind whose list couldn’t be read is not searched', () => {
    expect(exclusionsOf({ live }, () => true)).toEqual({ kinds: ['live'], excludeCategoryIds: {} });
  });

  it('stays small: 350 hidden categories of 6 digits are under 4 KB', () => {
    const many = Array.from({ length: 350 }, (_, at) => category('movie', String(100_000 + at)));
    const request = exclusionsOf({ movie: many }, () => false);
    expect(JSON.stringify(request).length).toBeLessThan(4_000);
  });
});

it('asks for as much as the companion takes, and no more: it refuses the rest with a 400', () => {
  const { maxQueryLength: letters, perKind } = SEARCH_LIMITS;
  expect({ letters, perKind }).toEqual({ letters: COMPANION.letters, perKind: COMPANION.perKind });
});

describe('a title found is the one a list shows (US-37 AC7)', () => {
  it('has its account’s own host again, wherever the companion hid it', () => {
    const { source } = foundItemOf(answering(1), {
      ...hit('live', '## source.invalid ##', { id: '9' }),
      image: 'http://img.example/r?a=http%3A%2F%2Fsource.invalid%3A8080%2F1.png&b=source.invalid',
      epgChannelId: 'one.source.invalid',
    });
    expect(source.item).toMatchObject({
      name: '## provider.example ##',
      title: '## provider.example ##',
      image:
        'http://img.example/r?a=http%3A%2F%2Fprovider.example%3A8080%2F1.png&b=provider.example',
      epgChannelId: 'one.provider.example',
    });
  });

  it('carries its account, its key and its tags beside the item, not in it', () => {
    const found = foundItemOf(
      answering(2),
      hit('movie', 'Quill', { id: '9', langTags: ['fr'], rank: 4 }),
    );
    const { id, libraryKey } = accountOf(2);
    expect(found).toEqual({
      rank: 4,
      source: {
        accountId: id,
        libraryKey,
        itemKey: `${libraryKey}|movie|9`,
        langHint: ['fr'],
        item: { kind: 'movie', id: '9', name: 'Quill', title: 'Quill', categoryIds: ['7'] },
      },
    });
  });

  it('is marked adult when one of its categories is', () => {
    const adult = foundItemOf(answering(1, ['7']), hit('movie', 'Quill')).source.item.adult;
    expect([adult, foundItemOf(answering(1), hit('movie', 'Quill')).source.item.adult]).toEqual([
      true,
      undefined,
    ]);
  });
});
