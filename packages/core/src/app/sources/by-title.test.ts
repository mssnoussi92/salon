// What a channel's copies were before the indexes were asked (`compareItems` in a list of the same name),
// and what they are now (CORE-21c; ADR-0020 §2.3): none that was found may be lost. Invented names only.
import { expect, it } from 'vitest';
import {
  channelFactsOf,
  compareItems,
  itemFactsOf,
  MATCHING_RULES,
  type ItemSummary,
  type LangTag,
} from '../../domain/index.ts';
import { ranked } from './by-title.ts';

const NAMES = [
  ...['Channel A', 'FR: Channel A', '|FR| CHANNEL A FHD', 'AR: Channel A', 'Channel Aᴴᴰ'],
  ...['MA: Channel A', 'TN: Channel A HD', 'EN: Channel A', 'UK: Channel A', 'USA - Channel A'],
  ...['Channel A+', 'FR: Channel A+ HD', 'Channel A FHD+', 'Channel A 1', 'FR: Channel A +1'],
  ...['UK: Channel USA', 'Channel USA HD', 'US: Channel USA', 'KSA: Channel Egypt'],
  ...['AR: Channel Egypt', 'Channel Maroc', 'MA: Channel Maroc', 'FR: Event 1', 'Event 1 HD'],
  ...['قناة 1', 'AR: قناة 1 HD', 'Channel A DE', 'DE: Channel A DE', 'Channel A 480 HD'],
];
/** Those with a `+` that isn't a quality's. */
const WITH_PLUS = ['Channel A+', 'FR: Channel A+ HD', 'FR: Channel A +1'];
/** A list's name, and the languages it says. */
const LISTS: readonly (readonly [string, readonly LangTag[]])[] = [
  ...([
    ['SPORT', []],
    ['FR | SPORT', ['fr']],
    ['AR | MAROC', ['ar']],
  ] as const),
  ...([
    ['QATAR SPORTS', ['ar']],
    ['UK | SPORT', ['en']],
    ['FR | EVENTS', ['fr']],
  ] as const),
];

const CHANNELS = NAMES.map((name, at): ItemSummary => ({
  ...{ kind: 'live', id: String(at + 1), name, title: name, categoryIds: ['1'] },
}));

it('in a list of the same name every copy is found as before; a `+` makes it unsure, and only two countries’ codes another channel', () => {
  const lost = new Set<string>();
  const changed = new Set<string>();
  let before = 0;
  for (const [list, tags] of LISTS) {
    const factsOf = new Map(CHANNELS.map((one) => [one, itemFactsOf(one, tags, MATCHING_RULES)]));
    for (const origin of CHANNELS) {
      const facts = factsOf.get(origin) ?? null;
      if (facts === null) throw new Error(origin.name);
      const wanted = {
        ...{ keys: new Set<never>(), facts, title: null, written: [], adult: false },
        channel: channelFactsOf(origin.name, [list], MATCHING_RULES),
      };
      const now = ranked(wanted, CHANNELS, () => tags, MATCHING_RULES, {
        ...{ isAlike: () => true, namesOf: () => [list] },
      });
      for (const copy of CHANNELS) {
        const theirs = factsOf.get(copy) ?? null;
        const was = theirs && compareItems(facts, theirs);
        if (was === null || was === 'differs') continue;
        before += 1;
        const level = now.find(({ item }) => item === copy)?.level;
        const pair = [origin.name, copy.name].sort().join(' / ');
        if (level === undefined) lost.add(pair);
        const isUnsure = WITH_PLUS.includes(origin.name) !== WITH_PLUS.includes(copy.name);
        if (level !== undefined && level !== (isUnsure ? 'likely' : was)) changed.add(pair);
      }
    }
  }
  expect(before).toBeGreaterThan(500);
  // The names say it themselves (the orchestrator's decision).
  expect([...lost].sort()).toEqual([
    'MA: Channel A / TN: Channel A HD',
    'UK: Channel A / USA - Channel A',
    'UK: Channel USA / US: Channel USA',
  ]);
  expect([...changed]).toEqual([]);
});
