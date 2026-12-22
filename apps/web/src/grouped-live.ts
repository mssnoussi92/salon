// Live TV across the saved accounts (US-67; ADR-0020 §4): the composition root's part, in the first
// download. It answers whether Live TV is grouped (CORE-19d's setting, read with the view before
// the shell mounts: ./several-accounts.ts) and fetches the lists themselves, a lazy chunk
// (./grouped-live-parts.ts, 04 B7), the first time Live TV opens with two or more saved accounts.
// With one, nothing loads and Live TV is as before. The chunk also holds every saved server's
// content-language choices, which Settings → Content languages shows and changes (US-68): one
// instance, so the two never disagree. The zap lists Live TV hands the player are kept with their
// rows in the root's `zap` (US-67b), for other sources and the list over the video.
import type { GroupedLists, GroupedZapLists, LiveAccounts, LoadLanguageServers } from '@salon/ui';
import type { GroupedLiveSetting } from '@salon/core/app';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

export interface GroupedLiveDeps extends GroupedPartsDeps {
  /** CORE-19d: whether Live TV is grouped now. */
  readonly setting: Pick<GroupedLiveSetting, 'enabled'>;
  readonly view: GroupedPartsDeps['view'] & LiveAccounts['view'];
  /** Where Live TV keeps its grouped zap lists' rows (US-67b). */
  readonly zap: Pick<GroupedZapLists, 'keep'>;
}

export interface GroupedLiveSlot {
  /** Live TV's `accounts` dep. */
  readonly live: LiveAccounts;
  /** The lists once loaded (the player's list over the video, US-67b); null before. */
  readonly loaded: () => GroupedLists | null;
  /** Settings → Content languages' `servers`: null with one saved account. */
  readonly languages: LoadLanguageServers;
  /** The root's stop: the lists let go, before the library and the account services. */
  dispose(): void;
}

/** The chunk's loader; a test gives its own. */
export type LoadGroupedParts = () => Promise<{
  readonly createGroupedParts: (deps: GroupedPartsDeps) => GroupedParts;
}>;

const loadParts: LoadGroupedParts = () => import('./grouped-live-parts.ts');

export function createGroupedLiveSlot(
  deps: GroupedLiveDeps,
  load: LoadGroupedParts = loadParts,
): GroupedLiveSlot {
  let parts: GroupedParts | null = null;
  let making: Promise<GroupedParts | null> | null = null;
  let disposed = false;
  const several = (): boolean => deps.accounts.get().length >= 2;
  /** The chunk's parts, made once; null with one saved account, or when it didn't load. */
  function made(): Promise<GroupedParts | null> {
    if (parts !== null) return Promise.resolve(parts);
    if (disposed || !several()) return Promise.resolve(null);
    making ??= load().then(
      (chunk) => {
        if (disposed) return null;
        parts = chunk.createGroupedParts(deps);
        return parts;
      },
      (caught: unknown) => {
        // A chunk that didn't load (the server updated, the network): the account in use's
        // Live TV and choices; the next opening tries again.
        making = null;
        deps.log.warn('grouped live: the lists did not load', {
          kind: caught instanceof Error ? caught.name : typeof caught,
        });
        return null;
      },
    );
    return making;
  }
  return {
    live: {
      view: deps.view,
      grouped: deps.setting.enabled,
      several,
      zap: deps.zap,
      lists: () => made().then((each) => each?.lists ?? null),
    },
    loaded: () => parts?.lists ?? null,
    languages: () => made().then((each) => each?.languages ?? null),
    dispose() {
      disposed = true;
      parts?.dispose();
      parts = null;
    },
  };
}
