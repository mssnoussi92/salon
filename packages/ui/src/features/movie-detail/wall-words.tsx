// What the wall says of a film and of a series alike (UI-16; 05 §3.6, §4.8, §4.9): the facts a list knows,
// one line of them, the chips with the badge, and the window's picture.
import type { ItemSummary, LanguageChip } from '@salon/core/domain';
import {
  LanguageChips,
  PlayabilityBadge,
  type PlayabilityBadgeProps,
} from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';
import type { WindowPicture, YieldingLine } from '../../shell/stage/types.ts';
import { metaOf } from './meta.ts';

/** "2019", "rated 7.4": what a list knows of a film or a series, for the wall's line. */
export function knownFacts(item: ItemSummary | null, { t, format }: Translator) {
  const { year, rating } = metaOf(item, null);
  return {
    year: year === undefined ? undefined : String(year),
    rating: rating === undefined ? undefined : t('movie.rated', format.number(rating)),
  };
}

/** One line of the wall from the parts that are known (US-27 AC3). */
export const lineOf = (...parts: readonly (string | undefined)[]): string =>
  parts.filter((part) => part !== undefined).join(', ');

/**
 * The same line, where `gives` goes or shortens when the room runs out and what stands around it stays: a
 * film's genre and rating before its account's name, an episode's name before the hour it ends.
 */
export function yieldingLine(
  before: readonly (string | undefined)[],
  gives: readonly (string | undefined)[],
  after: readonly (string | undefined)[],
): string | YieldingLine {
  const [start, end] = [lineOf(...before), lineOf(...after)];
  const parts = gives.filter((part) => part !== undefined);
  if (parts.length === 0 || (start === '' && end === ''))
    return lineOf(...before, ...gives, ...after);
  return {
    before: start,
    gives: parts.map((part, i) => (start === '' && i === 0 ? part : `, ${part}`)),
    after: end === '' ? '' : `, ${end}`,
  };
}

const MINUTE = 60_000;

/** "1 h 48", "52 min": a film's length in a line where every letter counts (05 §3.6). */
export function shortLength(ms: number, { format }: Pick<Translator, 'format'>): string {
  const minutes = Math.round(ms / MINUTE);
  const over = minutes % 60;
  if (minutes < 60 || over === 0) return format.duration(ms);
  return `${String(Math.floor(minutes / 60))} h ${over < 10 ? '0' : ''}${String(over)}`;
}

/** The first `most` of the provider's genres, which it writes as one text; the sheet has them all. */
export const genresOf = (genre: string, most: number): string =>
  genre
    .split(/\s*[,/|]\s*/)
    .filter((each) => each !== '')
    .slice(0, most)
    .join(', ');

/** The window's picture (05 §2.14): the backdrop when there is one, the poster until then, else the ornament. */
export function pictureOf(item: ItemSummary, backdrop: string | undefined): WindowPicture {
  const seed = item.title;
  if (backdrop !== undefined) return { kind: 'backdrop', url: backdrop, seed };
  return item.image === undefined
    ? { kind: 'ornament', seed }
    : { kind: 'poster', url: item.image, seed };
}

/** The language chips, then the badge (05 §4.18). */
export function WallChips(props: {
  readonly chips: readonly LanguageChip[];
  readonly badge?: PlayabilityBadgeProps | null;
}) {
  const { chips, badge = null } = props;
  return (
    <>
      {chips.length > 0 && <LanguageChips chips={chips} />}
      {badge !== null && <PlayabilityBadge {...badge} />}
    </>
  );
}
