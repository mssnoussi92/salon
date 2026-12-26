// What decides which copy a card opens or follows with (CORE-20, DESIGN.md §6; US-71 AC5): the same for
// the grids (./grouped-live-parts.ts) and for the player's other sources (./other-sources-parts.ts).
import type { CardLibrary, CopyChoice, TitleCard } from '@salon/core/app';
import { ruledOut } from '@salon/core/capabilities';
import type { AccountId, LangTag } from '@salon/core/domain';
import type { CapabilityProfile, ReadableStore } from '@salon/core/ports';

export interface CopyChoiceDeps {
  /** The accounts that take part, the one in use first (`AccountsView.takingPart`). */
  readonly takingPart: ReadableStore<readonly AccountId[]>;
  /** The household's languages, the first wanted first (`TrackPreferences.audio`). */
  readonly languages: () => readonly LangTag[];
  /** This device's profile and engine: a copy that it can't play comes after those that it can. */
  readonly profile: CapabilityProfile;
  readonly engineMajor: number;
}

export function copyChoice(
  { takingPart, languages, profile, engineMajor }: CopyChoiceDeps,
  cards: Pick<CardLibrary, 'begun'> | undefined,
  card: TitleCard,
): CopyChoice {
  const begun = cards?.begun(card)?.copy ?? null;
  return {
    accounts: takingPart.get(),
    languages: languages(),
    cannotPlay: ({ container = '' }) => ruledOut(profile, { mode: 'vod', container }, engineMajor),
    ...(begun === null ? {} : { begun }),
  };
}
