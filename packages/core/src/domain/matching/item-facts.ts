// What one item is, for matching across saved accounts (ADR-0020 §2.2; CORE-19b): the title key,
// the year and the language facts. One function for channels, films, series and episodes' series;
// an episode itself is found through its series and its place (compare.ts), never by its title.
//
// The title key is the item's folded name (CORE-18a's `foldWords`), its raised letters and the like as
// plain ones (CHORE-NAMES-21), without what the classifier reads as a leading prefix code or a marker,
// without the quality and version words of `MATCH_RULES`, and for films and series without the year
// word. Language words are never dropped from a title and give no fact ("The French Film" keeps
// "french"): only a prefix and markers are language facts on an item, as `VF` is a version word, not a
// language.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import { readItemSignals } from '../language/name-reader.ts';
import { withPlainMarks } from '../language/plain-letters.ts';
import { isHeading } from '../text/channel-name.ts';
import { ITEM_MATCHING_RULES } from './rules.ts';
import type { ItemFactsInput, ItemMatchFacts, ItemMatchingRules, MatchRules } from './types.ts';

/** A word that may be a year: four ASCII digits (the fold turns Arabic-Indic digits into these). */
const FOUR_DIGITS = /^[0-9]{4}$/;

/** The words of a kind's names that are no part of a title. */
interface QualityWords {
  /** The quality and version words. */
  readonly words: ReadonlySet<string>;
  readonly pairs: ReadonlySet<string>;
  readonly besideWords: ReadonlySet<string>;
  readonly lastWords: ReadonlySet<string>;
  /** Those that a second look is for: few names have one. */
  readonly hints: ReadonlySet<string>;
}

const NO_MORE: MatchRules['live'] = {
  qualityWords: [],
  qualityPairs: [],
  besideWords: [],
  lastWords: [],
};

/** By rules object and kind, each built once. */
const qualities = new WeakMap<MatchRules, { live?: QualityWords; other?: QualityWords }>();

function qualityOf(kind: ItemFactsInput['kind'], rules: MatchRules): QualityWords {
  let built = qualities.get(rules);
  if (built === undefined) {
    built = {};
    qualities.set(rules, built);
  }
  const { qualityWords, versionWords, qualityPairs, live } = rules;
  const more = kind === 'live' ? live : NO_MORE;
  const pairs = [...qualityPairs, ...more.qualityPairs];
  const firsts = pairs.map((pair) => pair.split(' ')[0] as string);
  return (built[kind === 'live' ? 'live' : 'other'] ??= {
    words: new Set([...qualityWords, ...versionWords, ...more.qualityWords]),
    pairs: new Set(pairs),
    besideWords: new Set(more.besideWords),
    lastWords: new Set(more.lastWords),
    hints: new Set([...firsts, ...more.besideWords, ...more.lastWords]),
  });
}

/** A word of a title. */
interface TitleWord {
  readonly word: string;
  /** It says a quality here, and may be a name: it goes only when another word is left. */
  readonly mayGo: boolean;
}

/** The words without those that say a quality. */
function titleWordsOf(
  words: readonly string[],
  { words: drop, pairs, besideWords, lastWords, hints }: QualityWords,
): TitleWord[] {
  if (!words.some((word) => hints.has(word))) {
    return words.filter((word) => !drop.has(word)).map((word) => ({ word, mayGo: false }));
  }
  const says = words.map((word) => drop.has(word));
  for (let at = 1; at < words.length; at += 1) {
    const isPair = pairs.has(`${words[at - 1] as string} ${words[at] as string}`);
    if (isPair) says.fill(true, at - 1, at + 1);
  }
  // From the end, so that two of them both go (`HQ RAW`).
  for (let at = words.length - 1; at >= 0; at -= 1) {
    const word = words[at] as string;
    const isBeside = says[at + 1] === true || says[at - 1] === true;
    const isLast = at === words.length - 1;
    if (isBeside ? besideWords.has(word) || lastWords.has(word) : isLast && lastWords.has(word)) {
      says[at] = true;
    }
  }
  return words.flatMap((word, at) => (drop.has(word) ? [] : [{ word, mayGo: says[at] === true }]));
}

function isYearWord(word: string, rules: MatchRules): boolean {
  if (!FOUR_DIGITS.test(word)) return false;
  const year = Number(word);
  return year >= rules.yearMin && year <= rules.yearMax;
}

/**
 * The year of a film or a series (ADR-0020 §2.2 item 2), taken out of `title` when it stands there.
 * `item.year` when set: its last word in the title is the year word. Else the last word from
 * `yearMin` to `yearMax`. Either way the word goes only when another word remains, so a title that
 * is a year stays a title (`1917`).
 */
function takeYear(
  title: TitleWord[],
  given: number | undefined,
  rules: MatchRules,
): number | undefined {
  if (given !== undefined) {
    const at = title.map(({ word }) => word).lastIndexOf(String(given));
    if (at >= 0 && title.length > 1) title.splice(at, 1);
    return given;
  }
  for (let at = title.length - 1; at >= 0; at -= 1) {
    const { word } = title[at] as TitleWord;
    if (!isYearWord(word, rules)) continue;
    if (title.length === 1) return undefined;
    title.splice(at, 1);
    return Number(word);
  }
  return undefined;
}

/**
 * The facts of one item (ADR-0020 §2.2). Null when no title word is left (a name of quality and
 * version words only), and for an episode.
 *
 *   itemFactsOf({ kind: 'live', name: 'FR: Channel A HD' }, ['fr'])
 *   // { kind: 'live', key: 'channel a', langFacts: ['fr'] }; `Channel Aᴴᴰ` and `CHANNEL A 1080` have
 *   // the same key
 *   itemFactsOf({ kind: 'movie', name: 'The Long Film [MULTI] 2019' }, [])
 *   // { kind: 'movie', key: 'the long film', year: 2019, langFacts: [] }
 *
 * A heading among the channels (`#### CHANNEL A ####`) is no copy of the channel it names: its key
 * says so, and two accounts' same heading still have the same one.
 *
 * `categoryTags` are the tags of the category the item was read from: its language facts when its
 * name has no prefix code. Pure; `rules` defaults to the shipped ones.
 */
export function itemFactsOf(
  item: ItemFactsInput,
  categoryTags: readonly LangTag[],
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): ItemMatchFacts | null {
  if (item.kind === 'episode') return null;
  const words: string[] = [];
  const markers = new Set<LangTag>();
  let prefix: LangTag | undefined;
  for (const { word, match } of readItemSignals(withPlainMarks(item.name), rules.language)) {
    if (match === undefined) {
      words.push(word);
    } else if (match.rule === 'prefix') {
      prefix = match.tag;
    } else {
      markers.add(match.tag);
    }
  }

  const title = titleWordsOf(words, qualityOf(item.kind, rules.match));
  const year = item.kind === 'live' ? undefined : takeYear(title, item.year, rules.match);
  if (title.length === 0) return null;
  const sure = title.filter(({ mayGo }) => !mayGo);

  const langFacts = LANG_TAGS.filter(
    (tag) =>
      markers.has(tag) || (prefix === undefined ? categoryTags.includes(tag) : tag === prefix),
  );
  // No folded word holds a `#`.
  const mark = item.kind === 'live' && isHeading(item.name) ? '# ' : '';
  const key = mark + (sure.length > 0 ? sure : title).map(({ word }) => word).join(' ');
  return year === undefined
    ? { kind: item.kind, key, langFacts }
    : { kind: item.kind, key, year, langFacts };
}
