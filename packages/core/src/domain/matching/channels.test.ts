// What a channel says beside its key (CORE-21c; ADR-0020 §2.3). Invented names only.
import { describe, expect, it } from 'vitest';
import { THEME_RULES } from '../salon/themes.ts';
import { foldWords } from '../text/normalise.ts';
import { MATCHING_RULES } from './all-rules.ts';
import { channelFactsOf, compareChannels, EVENT_WORDS, type ChannelFacts } from './channels.ts';

const of = (name: string, ...lists: readonly string[]): ChannelFacts =>
  channelFactsOf(name, lists, MATCHING_RULES);

describe('channelFactsOf', () => {
  it.each([
    ['MA: Channel A', 'ma'],
    ['|TN| Channel A', 'tn'],
    ['ᵁᴷ: Channel A', 'uk'],
    ['USA - Channel A', 'us'],
    // A language, or no code at all: the key has the word.
    ['AR: Channel A', null],
    ['FR | Channel A', null],
    ['Channel USA HD', null],
    ['Channel | USA', null],
    ['USA Channel', null],
    ['Maroc: Channel A', null],
  ])('%s: the code is %s', (name, code) => {
    expect(of(name, 'AR | SPORT').code).toBe(code);
  });

  it('says the code’s country, else its lists’, each once', () => {
    expect(of('MA: Channel A', 'AR | TUNISIE').countries).toEqual(['ma']);
    expect(of('Channel Maroc', 'TUNISIE', 'AR | TUNISIE HD', 'QATAR').countries).toEqual([
      ...['qa', 'tn'],
    ]);
    expect(of('Channel USA', 'AR | SPORT').countries).toEqual([]);
  });

  it.each([
    ['Channel A', ''],
    ['Channel A+', 'a+'],
    ['Channel A + HD', 'a+'],
    ['Channel A＋', 'a+'],
    ['Channel A⁺ ᴴᴰ', 'a+'],
    ['Channel A +1', '+1'],
    ['Channel A+ +1', 'a+ +1'],
    ['Channel A FHD+', ''],
    ['Channel A 4K +', ''],
    ['+ Channel A +', 'a+'],
  ])('%s: its `+` is "%s"', (name, pluses) => {
    expect(of(name).pluses).toBe(pluses);
  });

  it('knows a list of events by the words of the theme', () => {
    const { en, fr, ar } = THEME_RULES.themes.live.events ?? {};
    const words = [...(en ?? []), ...(fr ?? []), ...(ar ?? [])].map((one) =>
      foldWords(one).join(' '),
    );
    expect([...EVENT_WORDS].sort()).toEqual([...new Set(words)].sort());
  });
});

describe('compareChannels', () => {
  const MA = of('MA: Channel A');
  const PLAIN = of('Channel A');
  it.each([
    [MA, of('TN: Channel A'), 'another'],
    [MA, of('MA: Channel A HD'), 'same'],
    [MA, of('Channel A', 'AR | MAROC'), 'same'],
    [MA, of('Channel A', 'AR | TUNISIE'), 'unsure-apart'],
    [MA, PLAIN, 'unsure-apart'],
    [PLAIN, of('AR: Channel A'), 'unsaid'],
    [PLAIN, of('Channel A+'), 'unsure'],
    [of('Channel A +1'), of('Channel A 1'), 'unsure'],
    [PLAIN, of('Channel A', 'PPV'), 'unsure-apart'],
  ] as const)('either way round: %o, %o: %s', (a, b, said) => {
    expect([compareChannels(a, b), compareChannels(b, a)]).toEqual([said, said]);
  });
});
