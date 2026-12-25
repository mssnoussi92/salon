// Which accounts have the same lists (US-72 PR 3a; ADR-0024 §5.1). Invented names only.
import { beforeEach, describe, expect, it } from 'vitest';
import { testClock } from '../../data/catalogue.test-support.ts';
import type { AccountId, Category, ItemSummary, SourceKey } from '../../domain/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { createSameLists, type SameLists } from './same-lists.ts';

const [A, B] = ['a', 'b'] as [AccountId, AccountId];
const categoriesOf = (...names: readonly string[]): readonly Category[] =>
  names.map((name, order) => ({
    id: String(order + 1),
    kind: 'live',
    name,
    order,
    adult: false,
    langTags: [],
  }));
const items = (...names: readonly string[]): readonly ItemSummary[] =>
  names.map((name, at) => ({
    kind: 'live',
    id: String(at + 1),
    name,
    title: name,
    categoryIds: [],
  }));

let clock: ReturnType<typeof testClock>;
let categories: Record<string, readonly Category[]>;
let servers: Record<string, string>;
let replacedAt: Record<string, number>;
let same: SameLists;

const create = (): SameLists =>
  createSameLists({
    categories: (id) => categories[id] ?? [],
    server: (id) => servers[id] as SourceKey | undefined,
    replacedSince: (id, at) => (replacedAt[id] ?? -1) >= at,
    clock,
    keptForMs: 12 * HOUR,
  });

beforeEach(() => {
  clock = testClock();
  categories = { a: categoriesOf('SPORT', 'NEWS'), b: categoriesOf('SPORT', 'NEWS') };
  servers = { a: 'x', b: 'x' };
  replacedAt = {};
  same = create();
});

function noteBoth(): void {
  same.note(A, '1', items('Larkhollow'));
  same.note(B, '1', items('Larkhollow'));
}

describe('two accounts', () => {
  it('may have the same lists on one server with equal categories, whatever their order', () => {
    categories['b'] = [...(categories['a'] ?? [])].reverse();
    expect(same.areCandidates(A, B)).toBe(true);
    categories['b'] = categoriesOf('SPORT', 'INFOS');
    expect(same.areCandidates(A, B)).toBe(false);
    categories['b'] = categoriesOf('SPORT', 'NEWS', 'KIDS');
    expect(same.areCandidates(A, B)).toBe(false);
    categories['b'] = categories['a'] ?? [];
    servers['b'] = 'y';
    expect(same.areCandidates(A, B)).toBe(false);
  });

  it('are no candidates while their categories aren’t known', () => {
    categories = {};
    expect(same.areCandidates(A, B)).toBe(false);
    expect(same.compare(A, B)).toBe('different');
  });

  it('are the same once a list that both were asked for is', () => {
    expect(same.compare(A, B)).toBe('unknown');
    same.note(A, '1', items('Larkhollow'));
    same.note(B, '2', items('Larkhollow'));
    expect(same.compare(A, B)).toBe('unknown');
    same.note(B, '1', items('Larkhollow'));
    expect(same.compare(A, B)).toBe('same');
    expect(same.compare(B, A)).toBe('same');
  });

  it('aren’t proven the same by an empty list, and one empty on one side is a difference', () => {
    same.note(A, '1', []);
    same.note(B, '1', []);
    expect(same.compare(A, B)).toBe('unknown');
    same.note(B, '1', items('Larkhollow'));
    expect(same.compare(A, B)).toBe('different');
  });

  it('are different at the first difference, whatever was equal', () => {
    noteBoth();
    same.note(A, '2', items('Mossgate'));
    same.note(B, '2', items('Mossgate', 'Fernley'));
    expect(same.compare(A, B)).toBe('different');
  });
});

describe('what was learnt goes', () => {
  beforeEach(noteBoth);

  it('after 12 hours', () => {
    clock.advance(12 * HOUR - 1);
    expect(same.compare(A, B)).toBe('same');
    clock.advance(1);
    expect(same.compare(A, B)).toBe('unknown');
  });

  it('when a category more is there, for both', () => {
    categories = {
      a: categoriesOf('SPORT', 'NEWS', 'KIDS'),
      b: categoriesOf('SPORT', 'NEWS', 'KIDS'),
    };
    expect(same.compare(A, B)).toBe('unknown');
  });

  it('when the account was replaced, on its server or by another one', () => {
    replacedAt['b'] = clock.monotonic();
    expect(same.compare(A, B)).toBe('unknown');
    clock.advance(1);
    noteBoth();
    expect(same.compare(A, B)).toBe('same');
    servers = { a: 'y', b: 'y' };
    expect(same.compare(A, B)).toBe('unknown');
  });

  it('and says nothing of another kind: films and series have their own', () => {
    expect(create().compare(A, B)).toBe('unknown');
  });
});
