// "When Salon opens: the last channel" (PERS-05, J14; 05 §4.12): whether this start goes to the channel
// watched last, and how. A lazy chunk of its own, asked for only on a device that chose it.
// - A fresh start only: the page was opened, not reloaded (an update, Reset app and a page that lost its
//   memory reload it), nor come back to, and its address names no screen but Home. When the browser
//   doesn't say how the page was opened, Home.
// - The channel is the one Home would show (CORE-11e): its server saved and shown, its category neither
//   hidden nor adult while those are. Under All accounts it plays from the account that takes part.
// - Library reads only: no request to a provider before the player's own, and Home, under the player,
//   asks for nothing until Back shows it. What fails here is Home; what fails after is the player's.
import type { ReadableStore } from '@salon/core/ports';
import type { AcrossAccounts, Navigation } from '../../shell/types.ts';
import type { OneLibrary } from '@salon/core/app';
import type { HomeChannel, HomeLastChannel } from './types.ts';
import { createWatch, type WatchDeps } from './watch.ts';

export interface StartChannelDeps extends WatchDeps {
  /** How the page was opened. */
  readonly page: {
    readonly hash: string;
    /** The browser's own; absent (a test's page): not known. */
    readonly performance?: Pick<Performance, 'getEntriesByType'> | undefined;
  };
  /** The channel watched last has been read from the device. */
  readonly read: Promise<void>;
  readonly library: OneLibrary;
  /** Several accounts are shown together, and their library; absent with one. */
  readonly together?: ReadableStore<boolean> | undefined;
  readonly across?: Pick<AcrossAccounts, 'load'> | undefined;
}

/** The addresses that name no screen: a bookmark made on Home is one. */
const HOME_HASHES: readonly string[] = ['', '#', '#/', '#/home'];

function isFresh({ hash, performance }: StartChannelDeps['page']): boolean {
  if (!HOME_HASHES.includes(hash)) return false;
  const [entry] = performance?.getEntriesByType('navigation') ?? [];
  return entry !== undefined && 'type' in entry && entry.type === 'navigate';
}

/** Opens the player on the channel, over the screen shown; null: this start is Home's. */
export async function startChannel(
  deps: StartChannelDeps,
): Promise<((navigation: Navigation) => void) | null> {
  if (!isFresh(deps.page)) return null;
  await deps.read;
  const lists = deps.together?.get() === true ? await deps.across?.load() : null;
  let channel: HomeLastChannel | null;
  let favourites: readonly HomeChannel[];
  if (lists == null) {
    await deps.library.ready();
    channel = deps.library.lastChannel.get();
    favourites = deps.library.favourites.live.get();
  } else {
    await lists.library.ready();
    channel = lists.library.lastChannel.get();
    favourites = channel === null ? [] : await lists.live.favourites();
  }
  if (channel === null) return null;
  const last = channel;
  return (navigation) => createWatch(navigation, deps).last(last, favourites);
}
