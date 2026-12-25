// What one item is, for matching across saved accounts (ADR-0020 §2.2; CORE-19b): the title key,
// the year and the language facts. One function for channels, films, series and episodes' series;
// an episode itself is found through its series and its place (compare.ts), never by its title.
//
// The title key is the item's folded name (CORE-18a's `foldWords`) without what the classifier
// reads as a leading prefix code or a marker, without the quality and version words of
// `MATCH_RULES`, and for films and series without the year word. Language words are never dropped
// from a title and give no fact ("The French Film" keeps "french"): only a prefix and markers are
// language facts on an item, as `VF` is a version word, not a language.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import { readItemSignals } from '../language/name-reader.ts';
import { isHeading } from '../text/channel-name.ts';
import { ITEM_MATCHING_RULES } from './rules.ts';
import type { ItemFactsInput, ItemMatchFacts, ItemMatchingRules, MatchRules } from './types.ts';

/** A word that may be a year: four ASCII digits (the fold turns Arabic-Indic digits into these). */
const FOUR_DIGITS = /^[0-9]{4}$/;

/** The quality and version words as one set, built once per rules object. */
const droppedWords = new WeakMap<MatchRules, ReadonlySet<string>>();

function dropped(rules: MatchRules): ReadonlySet<string> {
  let words = droppedWords.get(rules);
  if (words === undefined) {
    words = new Set([...rules.qualityWords, ...rules.versionWords]);
    droppedWords.set(rules, words);
  }
  return words;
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
  title: string[],
  given: number | undefined,
  rules: MatchRules,
): number | undefined {
  if (given !== undefined) {
    const at = title.lastIndexOf(String(given));
    if (at >= 0 && title.length > 1) title.splice(at, 1);
    return given;
  }
  for (let at = title.length - 1; at >= 0; at -= 1) {
    const word = title[at] as string;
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
 *   // { kind: 'live', key: 'channel a', langFacts: ['fr'] }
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
  const drop = dropped(rules.match);
  const title: string[] = [];
  const markers = new Set<LangTag>();
  let prefix: LangTag | undefined;
  for (const { word, match } of readItemSignals(item.name, rules.language)) {
    if (match === undefined) {
      if (!drop.has(word)) title.push(word);
    } else if (match.rule === 'prefix') {
      prefix = match.tag;
    } else {
      markers.add(match.tag);
    }
  }

  const year = item.kind === 'live' ? undefined : takeYear(title, item.year, rules.match);
  if (title.length === 0) return null;

  const langFacts = LANG_TAGS.filter(
    (tag) =>
      markers.has(tag) || (prefix === undefined ? categoryTags.includes(tag) : tag === prefix),
  );
  // No folded word holds a `#`.
  const mark = item.kind === 'live' && isHeading(item.name) ? '# ' : '';
  const key = mark + title.join(' ');
  return year === undefined
    ? { kind: item.kind, key, langFacts }
    : { kind: item.kind, key, year, langFacts };
}
