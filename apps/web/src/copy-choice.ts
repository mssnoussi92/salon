// What decides which copy a card opens or follows with (CORE-20, DESIGN.md §6; US-71 AC5): the same for
// the grids (./grouped-live-parts.ts) and for the player's other sources (./other-sources-parts.ts).
import {
  nextCopies,
  type AccountItem,
  type CardLibrary,
  type CopyChoice,
  type TitleCard,
} from '@salon/core/app';
import { ruledOut } from '@salon/core/capabilities';
import type { AccountId, Codecs, ItemKey, LangTag } from '@salon/core/domain';
import type { CapabilityProfile, ReadableStore } from '@salon/core/ports';

export interface CopyChoiceDeps {
  /** The accounts that take part, the one in use first (`AccountsView.takingPart`). */
  readonly takingPart: ReadableStore<readonly AccountId[]>;
  /** The household's languages, the first wanted first (`TrackPreferences.audio`). */
  readonly languages: () => readonly LangTag[];
  /** This device's profile and engine: a copy that it can't play comes after those that it can. */
  readonly profile: CapabilityProfile;
  readonly engineMajor: number;
  /** The copies that a page's details have ruled out (`versionInstead`): a list doesn't say why. */
  readonly known?: ReadonlySet<ItemKey>;
  /** The copies whose picture came here since the app started: no rule speaks against them. */
  readonly played?: ReadonlySet<ItemKey>;
}

const vod = (container: string | undefined, codecs?: Codecs) => ({
  mode: 'vod' as const,
  container: container ?? '',
  ...(codecs === undefined ? {} : { codecs }),
});

export function copyChoice(
  { takingPart, languages, profile, engineMajor, known, played }: CopyChoiceDeps,
  cards: Pick<CardLibrary, 'begun'> | undefined,
  card: TitleCard,
): CopyChoice {
  const begun = cards?.begun(card)?.copy ?? null;
  const itemsIn = (keys: ReadonlySet<ItemKey> | undefined) =>
    new Set(card.sources.filter(({ itemKey }) => keys?.has(itemKey) === true).map((of) => of.item));
  const out = itemsIn(known);
  const fine = itemsIn(played);
  return {
    accounts: takingPart.get(),
    languages: languages(),
    cannotPlay: (item) =>
      !fine.has(item) && (out.has(item) || ruledOut(profile, vod(item.container), engineMajor)),
    ...(begun === null ? {} : { begun }),
  };
}

/**
 * What Play has instead of `open` when the profile's rules say that this device can't play it: its
 * account's next version, in its language (OD-26; DESIGN.md §7, "A copy known not to play here"). Null
 * when no rule says so, or when there is none. A copy that has played here wins over the rules, which are
 * starting values: one whose picture came since the app started, or the title's copy begun last.
 */
export function versionInstead(
  { profile, engineMajor, played }: Pick<CopyChoiceDeps, 'profile' | 'engineMajor' | 'played'>,
  choice: CopyChoice,
  card: TitleCard,
  open: AccountItem,
  codecs: Codecs | undefined,
): AccountItem | null {
  if (played?.has(open.itemKey) === true || choice.begun?.itemKey === open.itemKey) return null;
  if (!ruledOut(profile, vod(open.item.container, codecs), engineMajor)) return null;
  return nextCopies(card, open, choice)[0] ?? null;
}
