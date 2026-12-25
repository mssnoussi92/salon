// The signals that may say the language of a list whose name doesn't (US-72; ADR-0024 §4): the letters it
// is written in, then two that count voices, with their thresholds. Pure. The count tries them on real names; the rail places a list by those that are on.
import type { Category } from '../catalogue.ts';
import { isInArabicLetters } from '../language/arabic-letters.ts';
import { readItemSignals } from '../language/name-reader.ts';
import { NAME_RULES } from '../language/words.ts';
import { groupsOf } from './groups.ts';
import type { SalonGroup } from './types.ts';

export interface SignalRule {
  /**
   * Whether it places lists on the rail. True once the count has found it right 95 times in 100 on the
   * names that do say their language (ADR-0024 §4, §8): the orchestrator's count decides, one by one.
   */
  readonly isOn: boolean;
  /** So many of them say a language, at least. */
  readonly sayingAtLeast: number;
  /** And this share of all, in per cent. */
  readonly sayingShare: number;
  /** And this share of those that do say the same one. */
  readonly agreeing: number;
}

/** One for each of `LANGUAGE_SIGNALS` but the name. The letters have nothing to count. */
export interface SignalRules {
  readonly letters: Pick<SignalRule, 'isOn'>;
  readonly items: SignalRule;
  readonly account: SignalRule;
}

/**
 * DATA. The letters are on by the count on real names (AM-58): it isn't the language of the films that they
 * say, but who the list is written for. The other two are a proposal, which no count has tried yet
 * (ADR-0024 §8).
 */
export const SIGNAL_RULES: SignalRules = {
  letters: { isOn: true },
  items: { isOn: false, sayingAtLeast: 10, sayingShare: 50, agreeing: 80 },
  account: { isOn: false, sayingAtLeast: 10, sayingShare: 0, agreeing: 90 },
};

/** How many of a list's titles, or of an account's lists, say each language. */
export interface Voices {
  readonly all: number;
  /** One that says two languages counts once here, and once for each below. */
  readonly saying: number;
  readonly of: Readonly<Partial<Record<SalonGroup, number>>>;
}

export const NO_VOICE: Voices = { all: 0, saying: 0, of: {} };

/** With one more, or with `by` -1 without one: a list has no say in its own place. */
export function withVoice(voices: Voices, groups: readonly SalonGroup[], by: 1 | -1 = 1): Voices {
  const of = { ...voices.of };
  for (const group of groups) of[group] = (of[group] ?? 0) + by;
  const saying = voices.saying + (groups.includes('unsaid') ? 0 : by);
  return { all: voices.all + by, saying, of };
}

/**
 * Where a signal may place a list: a language before the subtitles, when all say both. Never in
 * `other`, which no switch of the household shows.
 */
const PLACES: readonly SalonGroup[] = ['ar', 'fr', 'en', 'sub'];

/** The language that a signal gives, if it gives one. */
export function placeOf(
  { all, saying, of }: Voices,
  { sayingAtLeast, sayingShare, agreeing }: Omit<SignalRule, 'isOn'>,
): SalonGroup | undefined {
  if (saying < sayingAtLeast || saying * 100 < all * sayingShare) return undefined;
  return PLACES.find((place) => (of[place] ?? 0) * 100 >= saying * agreeing);
}

/**
 * Where the letters place a list: with the Arabic ones, or nowhere. Of a list whose name says no language
 * only, and once it was read: a name that nobody has read yet may have a code.
 */
export const placeByLetters = ({ name, about }: Pick<Category, 'name' | 'about'>) =>
  about?.groups.includes('unsaid') === true && isInArabicLetters(name) ? 'ar' : undefined;

/** What the names of a list's titles or channels say: a code in front, or a marker. */
export const voicesOfItems = (names: readonly string[]): Voices =>
  names.reduce((voices, name) => {
    const words = readItemSignals(name, NAME_RULES);
    return withVoice(voices, groupsOf(words.flatMap(({ match }) => match?.tag ?? [])));
  }, NO_VOICE);
