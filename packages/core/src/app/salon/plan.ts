// Which list is asked after which (US-72 PR 3a; ADR-0024 §5.1, §5.2). Pure.
import type { AccountId, SourceKey } from '../../domain/index.ts';
import type { CategoryGroupMember } from '../sources/types.ts';
import type { ListRead, PlanReads } from './types.ts';

/** The first of each, then the second of each, and so on. */
function inTurns<T>(queues: readonly (readonly T[])[]): readonly T[] {
  const longest = Math.max(0, ...queues.map(({ length }) => length));
  return Array.from({ length: longest }, (_, at) =>
    queues.flatMap((queue) => queue.slice(at, at + 1)),
  ).flat();
}

export const planReads: PlanReads = (members) => {
  /** By server, then by the accounts whose categories are the same, then by category. */
  const servers = new Map<SourceKey, Map<AccountId, Map<string, CategoryGroupMember[]>>>();
  for (const { member, server, listsOf } of members) {
    if (!member.visible) continue;
    const accounts =
      servers.get(server) ?? new Map<AccountId, Map<string, CategoryGroupMember[]>>();
    servers.set(server, accounts);
    const lists = accounts.get(listsOf) ?? new Map<string, CategoryGroupMember[]>();
    accounts.set(listsOf, lists);
    const { id, name } = member.category;
    const key = `${id}|${name}`;
    const same = lists.get(key);
    if (same === undefined) lists.set(key, [member]);
    else same.push(member);
  }
  const readsOf = (
    lists: ReadonlyMap<string, readonly CategoryGroupMember[]>,
  ): readonly ListRead[] =>
    [...lists.values()].flatMap(([member, ...twins]) =>
      member === undefined ? [] : [{ member, twins }],
    );
  return inTurns(
    [...servers.values()].map((accounts) => inTurns([...accounts.values()].map(readsOf))),
  );
};
