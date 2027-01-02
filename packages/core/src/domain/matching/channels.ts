// What a channel says beside its key (ADR-0020 §2.3; CORE-21c). A key is enough in a list of the same
// name; in a whole account two channels may share one: `Channel 1` in Arabic is one channel in Morocco and
// another one in Tunisia, and the key keeps no `+`. In doubt a copy stays in the list of sources and never
// plays by itself. It is dropped only when the two names themselves say that it is another channel.
import { classifyCategory } from '../language/classify.ts';
import { readItemSignals, startReading, wordOf } from '../language/name-reader.ts';
import { withPlainMarks } from '../language/plain-letters.ts';
import { foldWords } from '../text/normalise.ts';
import type { MatchingRules } from './types.ts';

export interface ChannelFacts {
  /** The country of the code that its name starts with (`MA: …`), which the key doesn't keep. */
  readonly code: string | null;
  /** That one, else those that its lists name; empty: nobody says one. */
  readonly countries: readonly string[];
  /** Each `+` of the name that isn't a quality's: behind a word (`A+`), or before a number (`+1`). */
  readonly pluses: string;
  /** Its name or one of its lists is of events, which each provider numbers in its own way. */
  readonly isEvent: boolean;
}

/** Folded. They are those of the theme of the smart categories (domain/salon/themes.ts; a test). */
export const EVENT_WORDS: readonly string[] = [
  ...['event', 'events', 'ppv', 'pay per view', 'evenement', 'evenements'],
  ...['احداث', 'مناسبات'],
];

/** The countries that a list's name says, by its code or its words (`AR | MAROC`). */
function countriesIn(list: string, rules: MatchingRules): readonly string[] {
  const { places, unclaimed } = classifyCategory(list, 'live', rules.language);
  if (places.length > 0) return places;
  // The code said the language (`AR`): the words after it may say the country.
  return classifyCategory(unclaimed.join(' '), 'live', rules.language).places;
}

/** Only the code: `Channel USA` is a channel's name, and its key has the word. */
function codeOf(name: string, rules: MatchingRules): string | null {
  const match = readItemSignals(name, rules.language)[0]?.match;
  if (match?.rule !== 'prefix') return null;
  return classifyCategory(`${match.phrase}: -`, 'live', rules.language).places[0] ?? null;
}

function plusesOf(name: string, { match }: MatchingRules): string {
  const parts = name.split(/[+\uFF0B]/);
  const signs = parts.slice(1).map((after, at) => {
    if (/^[0-9]/.test(after)) return '+1';
    const words = foldWords(parts[at] ?? '');
    const last = words[words.length - 1];
    const isQuality = (word: string): boolean =>
      match.qualityWords.includes(word) || match.live.qualityWords.includes(word);
    return last === undefined || isQuality(last) ? '' : 'a+';
  });
  return signs.filter((sign) => sign !== '').join(' ');
}

function isOfEvents(text: string, rules: MatchingRules): boolean {
  const { words } = startReading(text, rules.language);
  const folded = ` ${words.map(wordOf).join(' ')} `;
  return EVENT_WORDS.some(
    (one) => folded.includes(` ${one} `) || words.some(({ forms }) => forms.includes(one)),
  );
}

/**
 * Some countries have no rule, and nobody says them (`FR | BELGIQUE`).
 *
 *   channelFactsOf('MA: Channel 1', ['AR | SPORT'], MATCHING_RULES).countries // ['ma']
 *   channelFactsOf('Channel 1', ['AR | MAROC'], MATCHING_RULES).countries     // ['ma'], and no code
 */
export function channelFactsOf(
  name: string,
  lists: readonly string[],
  rules: MatchingRules,
): ChannelFacts {
  const plain = withPlainMarks(name);
  const code = codeOf(plain, rules);
  const ofLists = (): string[] =>
    [...new Set(lists.flatMap((list) => countriesIn(list, rules)))].sort();
  return {
    code,
    countries: code === null ? ofLists() : [code],
    pluses: plusesOf(plain, rules),
    isEvent: [plain, ...lists.map(withPlainMarks)].some((text) => isOfEvents(text, rules)),
  };
}

/**
 * What two channels of one key are to each other. Symmetric.
 * - `another`: each name has a country's code, and they differ;
 * - `unsure`: in any list (a `+` that only one of them has);
 * - `unsure-apart`: in two lists of different names (events; two countries, or one that only one says);
 * - `same`: they say the same countries;
 * - `unsaid`: neither says one.
 */
export function compareChannels(
  a: ChannelFacts,
  b: ChannelFacts,
): 'another' | 'unsure' | 'unsure-apart' | 'same' | 'unsaid' {
  if (a.code !== null && b.code !== null && a.code !== b.code) return 'another';
  if (a.pluses !== b.pluses) return 'unsure';
  if (a.isEvent || b.isEvent) return 'unsure-apart';
  if (a.countries.length === 0 && b.countries.length === 0) return 'unsaid';
  return a.countries.join() === b.countries.join() ? 'same' : 'unsure-apart';
}
