// What puts two copies of a film or a series on one card (CORE-20; ADR-0020 §13; OD-24 item 2:
// "the title and the year agree"). One rule for the grids, the search and Home, over the facts of
// item-facts.ts. It is wider than `compareItems`' `exact`, which stays the rule of what may start by
// itself after a failure (ADR-0020 §3.3): a card may hold a French and an English copy, and the
// player still never changes the language alone.
import type { ItemMatchFacts } from './types.ts';

/** What a copy needs to share a card. */
export interface CardMatch {
  /** Only copies with the same key may share a card. Two kinds never have the same. */
  readonly key: string;
  /**
   * The year is known: the key is the title and the year, and every copy that has it is the same
   * film, whatever its account, its language or its quality. Else the title is all there is, and two
   * films may share it: the key holds the language facts too, and a card takes such a copy only from
   * an account that has just one (core/app/sources/cards/join.ts).
   */
  readonly dated: boolean;
}

/**
 * The card of a film or a series, from its facts.
 *
 *   `Dune (2021)`, `FR: Dune [4K] 2021`, `Dune VOSTFR (2021)` → `movie|dune|2021`, dated
 *   `Dune`, `Dune 4K` → `movie|dune||`, not dated: never with `Dune (2021)`
 *   `Example Series S01`, `Example Series S02` → two titles, so two cards
 */
export function cardMatchOf({ kind, key, year, langFacts }: ItemMatchFacts): CardMatch {
  return year === undefined
    ? { key: `${kind}|${key}||${langFacts.join(',')}`, dated: false }
    : { key: `${kind}|${key}|${String(year)}`, dated: true };
}
