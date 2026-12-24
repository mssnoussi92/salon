// What the household chose already, as the presets ask it (US-64; DESIGN.md §7): the languages it
// listens to, and those that its accounts show. No question of its own. Main thread.
import {
  DEFAULT_CONTENT_LANGUAGES,
  TRACK_LANGS,
  type AccountId,
  type PresetHousehold,
  type TrackLang,
} from '../../domain/index.ts';
import { derived, writable, type ReadableStore } from '../../ports/index.ts';
import type { TrackService } from '../playback/track-settings.ts';
import type { SmartTitlesDeps } from './types.ts';

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);

/** Whose titles a smart category has: all the accounts that take part, or the one in use (US-69). */
export const askedAccounts = ({
  accounts,
  view,
}: Pick<SmartTitlesDeps, 'accounts' | 'view'>): ReadableStore<readonly AccountId[]> =>
  derived(
    [view.together, view.takingPart, accounts],
    ([together, takingPart, views]) =>
      together ? takingPart : views.filter((one) => one.isActive).map(({ id }) => id),
    sameList,
  );

export interface PresetHouseholdDeps extends Pick<
  SmartTitlesDeps,
  'accounts' | 'account' | 'view' | 'languages'
> {
  readonly tracks: Pick<TrackService, 'prefs'>;
}

export interface PresetHouseholdHandle {
  /** `SmartTitlesDeps.household`. */
  readonly value: ReadableStore<PresetHousehold>;
  dispose(): void;
}

/**
 * Resolves once the choices of each account's library are read, so that no preset is offered by the
 * defaults and then taken away. It follows them afterwards, and says the last known ones while
 * others are read. Never rejects: a library whose choices can't be read shows the defaults, there as
 * in every list.
 */
export async function openPresetHousehold(
  deps: PresetHouseholdDeps,
): Promise<PresetHouseholdHandle> {
  const { account, accounts, languages, tracks } = deps;
  const asked = askedAccounts(deps);
  const libraries = derived(
    [asked, accounts],
    ([ids]) => [...new Set(ids.flatMap((id) => account(id)?.libraryKey ?? []))],
    sameList,
  );
  const shown = writable<readonly TrackLang[]>([], sameList);
  /** The last read: an older one that ends after it sets nothing. */
  let reading = Promise.resolve();
  let reads = 0;

  async function read(): Promise<void> {
    reads += 1;
    const mine = reads;
    const choices = libraries.get().map((key) => languages.of(key));
    await Promise.all(choices.map((one) => one.ready()));
    // A switch leaves nobody in use for a moment: the next one is on its way.
    if (mine !== reads || choices.length === 0) return;
    const selections = choices.map((one) => one.selection.get() ?? DEFAULT_CONTENT_LANGUAGES);
    shown.set(TRACK_LANGS.filter((language) => selections.some((one) => one[language])));
  }
  const readAgain = (): void => {
    reading = read();
  };

  const stops = [libraries.subscribe(readAgain), languages.onChanged(readAgain)];
  readAgain();
  let seen: Promise<void> | undefined;
  while (seen !== reading) {
    seen = reading;
    await seen;
  }
  return {
    value: derived([tracks.prefs, shown], ([{ audio }, now]) => ({ audio, shown: now })),
    dispose() {
      reads += 1;
      for (const stop of stops) stop();
    },
  };
}
