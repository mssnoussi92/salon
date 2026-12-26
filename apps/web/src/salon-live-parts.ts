// Salon's own categories of Live TV (US-72; ADR-0024): the composition root's part, a lazy chunk that
// the slot (./grouped-live.ts) loads when Live TV opens on a look that draws them, with two or more
// saved accounts. It shares with grouped Live TV each library's choices and the accounts' turns, so
// neither reads an account while the other does. What the household chose about the list is read
// before the first rail. Nothing is asked of a provider before a screen opens a rail.
import {
  createSalonChannels,
  createSalonChoices,
  createSalonRails,
  createSmartSetting,
  entryIn,
  maxChannelsOf,
  type SalonChannelsDeps,
  type SmartSettingDeps,
} from '@salon/core/app';
import type { SalonLive } from '@salon/ui';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

export interface SalonLiveDeps
  extends
    Pick<GroupedPartsDeps, 'pool' | 'data' | 'accounts' | 'view' | 'account' | 'clock' | 'log'>,
    Pick<SalonChannelsDeps, 'playback' | 'replacedSince'> {
  /** salon-library: the setting `smart.categories`. */
  readonly db: SmartSettingDeps['db'];
  /** The device's byte guard for one list (`CapabilityProfile.limits`): it bounds an entry too. */
  readonly maxCategoryBytes: number;
}

export interface SalonLiveParts extends SalonLive {
  dispose(): void;
}

export async function createSalonLive(
  deps: SalonLiveDeps,
  { languages, turns }: Pick<GroupedParts, 'languages' | 'turns'>,
): Promise<SalonLiveParts> {
  const { db, clock, log, maxCategoryBytes } = deps;
  const setting = createSmartSetting({ db, clock, log });
  await setting.load();
  const choices = createSalonChoices(setting);
  const shared = { ...deps, languages, turns };
  const rails = createSalonRails('live', {
    ...shared,
    choices,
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
    dispose() {
      channels.dispose();
      rails.dispose();
    },
  };
}
