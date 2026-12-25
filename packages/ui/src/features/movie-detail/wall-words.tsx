// What the wall says of a film and of a series alike (UI-16; 05 §3.6, §4.8, §4.9): the facts a list knows,
// one line of them, the chips with the badge, and the window's picture.
import type { ItemSummary, LanguageChip } from '@salon/core/domain';
import {
  LanguageChips,
  PlayabilityBadge,
  type PlayabilityBadgeProps,
} from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';
import type { WindowPicture } from '../../shell/stage/types.ts';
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
