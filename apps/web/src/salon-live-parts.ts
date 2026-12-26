// Salon's own categories of Live TV (US-72; ADR-0024): the composition root's part, a lazy chunk that
// the slot (./grouped-live.ts) loads when Live TV opens, with two or more
// saved accounts. It shares with grouped Live TV each library's choices and the accounts' turns, so
// neither reads an account while the other does. Nothing is asked of a provider before a screen opens a rail.
import {
  createSalonChannels,
  createSalonRails,
  entryIn,
  maxChannelsOf,
  type SalonChannelsDeps,
  type SalonChoicesSetting,
} from '@salon/core/app';
import type { SalonLive } from '@salon/ui';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

export interface SalonLiveDeps
  extends
    Pick<GroupedPartsDeps, 'pool' | 'data' | 'accounts' | 'view' | 'account' | 'clock' | 'log'>,
    Pick<SalonChannelsDeps, 'playback' | 'replacedSince'> {
  /** What the household chose, read (./salon-choices.ts): the root's one instance. */
  readonly choices: Pick<SalonChoicesSetting, 'value' | 'hide'>;
  /** The device's byte guard for one list (`CapabilityProfile.limits`): it bounds an entry too. */
  readonly maxCategoryBytes: number;
}

export interface SalonLiveParts extends SalonLive {
  dispose(): void;
}

export function createSalonLive(
  deps: SalonLiveDeps,
  { languages, turns }: Pick<GroupedParts, 'languages' | 'turns'>,
): SalonLiveParts {
  const { choices, clock, maxCategoryBytes } = deps;
  const shared = { ...deps, languages, turns };
  const rails = createSalonRails('live', {
    ...shared,
    // Live TV has no category by year.
    year: () => new Date(clock.now()).getFullYear(),
  });
  const channels = createSalonChannels({
    ...shared,
    rails,
    maxChannels: maxChannelsOf(maxCategoryBytes),
  });
  return {
    rails,
    channels,
    entryIn,
    view: () => choices.value.get().view,
    hide: (id) => choices.hide(id),
    dispose() {
      channels.dispose();
      rails.dispose();
    },
  };
}
