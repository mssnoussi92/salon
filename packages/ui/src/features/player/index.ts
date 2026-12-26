// The player (US-42; 05 §4.11, screens S15 film and S16 live): one FeatureModule with the route
// `/play/:kind/:id`, and the launcher that lists and pages call to play an item. The route holds
// IDs only (03 §3.6), so the item is handed over in memory. The screen itself is a lazy chunk
// (04 B7): this entry stays in the first download, so it holds the route table and the hand-over.
// With two or more saved accounts the route's load also waits for the other-sources policy (US-65,
// the root's lazy chunk), so the screen has it from its start; a policy that didn't load leaves
// the player as it is with one account. So it does for their libraries (US-69b): another account's
// next film or episode starts where that account's library says it was left.
// A channel's screen waits for the channel list too, a touch device's for the gestures, and every one but a
// TV's for the controls on their table, each a part of its own (./screen-parts.ts).
import type { PlayContext } from '@salon/core/ports';
import { ACCOUNT_PARAM, accountPath, acrossAccounts } from '../../shell/account-routes.ts';
import type { FeatureModule, RouteParams } from '../../shell/types.ts';
import { createLinkWarning } from '../stream-link/link-warning.ts';
import type { HintMemory } from './hint-count.ts';
import { readKeyHint } from './hint-read.ts';
import { MOVIE_PATH, moviePath } from '../movie-detail/path.ts';
import type { ScreenParts } from './screen-parts.ts';
import type { FilmLauncher, Handoff, LiveLauncher, PlayerDeps } from './types.ts';
import type { VolumeMemory } from './volume.ts';

export type { PlayerDeps, PlayerLauncher, PlayerSources } from './types.ts';

/** The player feature: its route, and the launcher (`play`, `lastChannel`, `lastFilm`). */
export interface PlayerFeature extends FeatureModule, LiveLauncher, FilmLauncher {
  lastFilm(): PlayContext | null;
}

/**
 * Where a reload of the player's address opens: never a playback by itself (03 §3.6; PRD §5.5).
 * A channel lands in Live TV, a film on its detail page (US-27), anything else on Home.
 */
export function reloadPathOf(params: RouteParams): string {
  const id = params['id'] ?? '';
  if (params['kind'] === 'live') return '/live';
  // The film's own account (US-69): its route named it unless it was the account in use.
  if (params['kind'] === 'movie' && id !== '') {
    return accountPath(moviePath(id), params[ACCOUNT_PARAM], '');
  }
  return '/home';
}

export function playerFeature(deps: PlayerDeps): PlayerFeature {
  const handoff: Handoff = { ctx: null };
  // The device's count for the live banner's key hint (US-23a): read now, so it is known by the
  // first zap, long after. A refusal is the count's to handle, once there is one.
  const hints: HintMemory = { stored: readKeyHint(deps.settings) };
  hints.stored?.catch(() => undefined);
  // The first-use link warning before Copy stream link (US-45a): the app's, or one for the page.
  const links = deps.links ?? createLinkWarning();
  // The volume a touch swipe chose (US-42c): kept for the page's session, from screen to screen.
  const volume: VolumeMemory = { level: null };
  /** The screen was loaded without other sources. */
  let alone = false;
  const parts: ScreenParts = {};
  /**
   * The loads of the parts that the device and the item handed over need beside the screen and that
   * aren't there (./screen-parts.ts). Read at each opening: the interface mode may be another one since the
   * last film (US-15 AC2), and a channel may come after it.
   */
  const missing = (): (() => Promise<unknown>)[] => {
    const loads: (() => Promise<unknown>)[] = [];
    if (deps.uiMode === 'touch' && parts.touch === undefined) {
      loads.push(() => import('./touch.ts').then((part) => (parts.touch = part)));
    }
    if (deps.uiMode !== 'tv' && parts.table === undefined) {
      loads.push(() => import('./table-part.ts').then((part) => (parts.table = part)));
    }
    if (handoff.ctx?.item.kind === 'live' && parts.guide === undefined) {
      loads.push(() => import('./guide-part.ts').then((part) => (parts.guide = part)));
    }
    return loads;
  };
  const loadParts = () => Promise.all(missing().map((load) => load()));
  const screen = acrossAccounts(() =>
    Promise.all([
      import('./player-screen.tsx'),
      (deps.sources?.() ?? Promise.resolve(null)).catch(() => null),
      loadParts(),
    ]).then(([m, sources]) => {
      alone = sources === null;
      return m.playerScreen(deps, handoff, hints, links, volume, sources, parts);
    }),
  );
  return {
    id: 'player',
    routes: [
      {
        pattern: '/play/:kind/:id',
        // The picture fills the screen: no wall and no table around it.
        stage: { tableTop: 744, light: 'off' },
        // Nor any light, until the screen says that nothing plays (05 §2.12, §4.14).
        touchLight: 'player',
        reload: reloadPathOf,
        load: async (ctx) => {
          const loaded = await screen.load(ctx);
          // Again: a channel may have been opened while a film's screen was on its way.
          await loadParts();
          return loaded;
        },
        stale: (ctx) =>
          screen.stale(ctx) || (alone && deps.several?.() === true) || missing().length > 0,
      },
    ],
    // `nav`, not `navigation`: that name is the browser's Navigation API to the compat lint.
    play(nav, ctx) {
      handoff.ctx = ctx;
      handoff.channel = ctx.item.kind === 'live' ? ctx : null;
      handoff.film = null;
      handoff.onPage = nav.path.get().startsWith(MOVIE_PATH);
      const { kind, id } = ctx.item;
      // The route names the item's account when it isn't the one in use (US-69; ADR-0020 §12.2).
      const inUse = deps.session?.active.get()?.id;
      const path = `/play/${kind}/${encodeURIComponent(id)}`;
      return nav.navigate(accountPath(path, ctx.accountId, inUse));
    },
    // Read once, by the Live TV screen that comes back after Back: a later return to it (from
    // Settings) doesn't land again on a channel played long before.
    lastChannel() {
      const last = handoff.channel ?? null;
      handoff.channel = null;
      return last;
    },
    // Read once too, by the page Back opens (US-70 AC10).
    lastFilm() {
      const last = handoff.film ?? null;
      handoff.film = null;
      return last;
    },
  };
}
