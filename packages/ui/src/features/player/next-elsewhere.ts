// The next episode that only another account has (CORE-20, OD-25 item 5; 05 §4.11.2). Once the last
// episode of the account that plays has ended, core is asked for it (`PlayerSources.nextElsewhere`,
// from the lists the app keeps for a day), and the end screen offers it with that account's name. It
// waits for OK: it isn't the player's `next`, so neither autoplay nor Next episode in the controls
// knows of it. Nothing is asked with one saved account, nor read while no card is known. The offer
// goes, and the question with it, when the screen leaves that end, or once the episode's own account
// has a next one after all.
import {
  writable,
  type Clock,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import type { AccountId } from '@salon/core/domain';
import type { AppServices } from '../../shell/types.ts';
import type { PlayerSources } from './types.ts';

/** An answer this soon stands first and takes the focus; a later one stands last, and doesn't. */
const SOON_MS = 1_000;

export interface NextElsewhere {
  /** "S02E05". */
  readonly season: number;
  readonly number: number;
  /** Its account's, as screens show it (US-10). */
  readonly nickname: string;
  readonly ctx: PlayContext;
  /** It came with the end screen: nobody has begun to read it, nor to press Back. */
  readonly soon: boolean;
}

/** What it reads of the screen's `PlayerView`: the episode played to its end, or anything else. */
interface EndView {
  readonly s: string;
  readonly ended?: true;
}

export function watchNextElsewhere(deps: {
  readonly find: PlayerSources['nextElsewhere'];
  readonly view: ReadableStore<EndView>;
  /** The next episode of the account that plays (US-36). */
  readonly own: ReadableStore<unknown>;
  readonly episode: () => PlayContext;
  readonly nicknameOf: (account: AccountId) => string;
  readonly servicesOf: (account: AccountId) => Pick<AppServices, 'library'>;
  readonly clock: Pick<Clock, 'monotonic'>;
}): { readonly offer: ReadableStore<NextElsewhere | null>; dispose(): void } {
  const { find, view, own, episode, nicknameOf, servicesOf, clock } = deps;
  const offer = writable<NextElsewhere | null>(null);
  let asking: AbortController | null = null;

  const drop = (): void => {
    asking?.abort();
    asking = null;
    offer.set(null);
  };
  const look = (): void => {
    const now = view.get();
    if (now.s !== 'stopped' || now.ended !== true || own.get() !== null) {
      drop();
      return;
    }
    if (asking !== null) return;
    const { signal } = (asking = new AbortController());
    const since = clock.monotonic();
    void find(episode(), signal).then((found) => {
      if (found === null || signal.aborted) return;
      const { accountId, item, itemKey, langHint, seriesId } = found;
      const nickname = nicknameOf(accountId);
      if (nickname === '') return; // the account has just been removed
      // Begun there before: it goes on where it was left, as an own next one does (US-40).
      const at = servicesOf(accountId).library?.resumeAt(itemKey);
      const start = at === undefined ? {} : { startAtSec: at };
      offer.set({
        season: found.episode.season,
        number: found.episode.number,
        nickname,
        ctx: { accountId, item, itemKey, langHint, seriesId, ...start },
        soon: clock.monotonic() - since <= SOON_MS,
      });
    });
  };
  const stops: readonly Unsubscribe[] = [view.subscribe(look), own.subscribe(look)];
  return {
    offer,
    dispose() {
      for (const stop of stops) stop();
      drop();
    },
  };
}
