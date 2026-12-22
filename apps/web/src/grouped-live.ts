// Live TV across the saved accounts (US-67; ADR-0020 §4): the composition root's part, in the first
// download. It answers whether Live TV is grouped (CORE-19d's setting, read with the view before
// the shell mounts: ./several-accounts.ts) and fetches the lists themselves, a lazy chunk
// (./grouped-live-parts.ts, 04 B7), the first time Live TV opens with two or more saved accounts.
// With one, nothing loads and Live TV is as before. The zap lists Live TV hands the player are kept
// with their rows in the root's `zap` (US-67b), for other sources and the list over the video.
import type { GroupedLists, GroupedZapLists, LiveAccounts } from '@salon/ui';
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
  let making: Promise<GroupedLists | null> | null = null;
  let disposed = false;
  const several = (): boolean => deps.accounts.get().length >= 2;
  return {
    live: {
      view: deps.view,
      grouped: deps.setting.enabled,
      several,
      zap: deps.zap,
      lists() {
        if (parts !== null) return Promise.resolve(parts.lists);
        if (disposed || !several()) return Promise.resolve(null);
        making ??= load().then(
          (chunk) => {
            if (disposed) return null;
            parts = chunk.createGroupedParts(deps);
            return parts.lists;
          },
          (caught: unknown) => {
            // A chunk that didn't load (the server updated, the network): the account in use's
            // Live TV; the next opening tries again.
            making = null;
            deps.log.warn('grouped live: the lists did not load', {
              kind: caught instanceof Error ? caught.name : typeof caught,
            });
            return null;
          },
        );
        return making;
      },
    },
    loaded: () => parts?.lists ?? null,
    dispose() {
      disposed = true;
      parts?.dispose();
      parts = null;
    },
  };
}
