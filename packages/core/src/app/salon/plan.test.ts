// The order in which an entry's lists are asked (US-72 PR 3a; ADR-0024 §5.2).
import { describe, expect, it } from 'vitest';
import type { AccountId, Category, LibraryKey, SourceKey } from '../../domain/index.ts';
import { planReads } from './plan.ts';
import type { ServerMember } from './types.ts';

/** `<account><list>` on a server, whose categories are those of the account `like`. */
function member(at: string, server: string, like = at.charAt(0), visible = true): ServerMember {
  const [account = '', id = ''] = at;
  const category: Category = {
    id,
    kind: 'live',
    name: `FR | SPORT ${id}`,
    order: 0,
    adult: false,
    langTags: ['fr'],
  };
  const accountId = account as AccountId;
  return {
    member: { accountId, libraryKey: server as LibraryKey, category, visible },
    server: server as SourceKey,
    listsOf: like as AccountId,
  };
}

const planOf = (members: readonly ServerMember[]): string[] =>
  planReads(members).map(({ member: one, twins }) =>
    [one, ...twins].map(({ accountId, category }) => `${accountId}${category.id}`).join('+'),
  );

describe('planReads', () => {
  it('takes the first list of each server, then the second ones', () => {
    const [x, y, z] = ['x', 'y', 'z'];
    expect(
      planOf([
        ...[member('a1', x), member('a2', x), member('a3', x)],
        ...[member('b1', y), member('c1', z), member('c2', z)],
      ]),
    ).toEqual(['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
  });

  it('gives a list once for the accounts with the same categories, whoever shows it', () => {
    expect(
      planOf([
        member('a1', 'x'),
        member('b1', 'x', 'a'),
        member('b2', 'x', 'a'),
        member('c1', 'y'),
      ]),
    ).toEqual(['a1+b1', 'c1', 'b2']);
  });

  it('lets the accounts of one server with other categories take turns', () => {
    expect(
      planOf([member('a1', 'x'), member('a2', 'x'), member('b1', 'x'), member('c1', 'y')]),
    ).toEqual(['a1', 'c1', 'b1', 'a2']);
  });

  it('asks for no hidden list', () => {
    expect(planOf([member('a1', 'x', 'a', false), member('b1', 'x', 'a')])).toEqual(['b1']);
    expect(planOf([])).toEqual([]);
  });
});
