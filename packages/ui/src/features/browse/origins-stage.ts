// Which rail stands in the place of Salon's own on the TV (UI-22; 05 §4.7.1): the one by language and by
// year, when the service has it, else today's. Framework-free, for ./browse-host.ts, which draws one of them.
// - While the service is asking (a second, three at most) neither is drawn: the screen is today's while its
//   rail loads, whole, and one of the two comes in its place. None ever flashes before the other.
// - The rail's own chunk is asked for when the service has it, never before. One that doesn't come leaves
//   today's rail.
// - On touch and on the laptop it is today's rail until they have a way to the languages (UI-22's third part):
//   there, nobody could leave the language that opens.
import type { OriginRailVisit } from '@salon/core/app';
import { writable, type Unsubscribe } from '@salon/core/ports';
import { lazyPart } from '../../shell/lazy-part.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import type { RailState } from '../live/live-view.ts';
import type { SalonRailModel } from '../live/salon-rail-model.ts';
import type { SalonRailEntry } from '../live/salon-rail.ts';
import type { BrowseModel } from './browse-view.ts';
import { createSalonModel, type SalonModelDeps } from './salon-model.ts';
import type { BrowseSection, BrowseShared } from './types.ts';

/** `opening`: nobody knows yet; `today`: the rail of US-72, or the provider's with one account. */
export type OriginsNow = 'opening' | 'origins' | 'today';

export interface OriginsStage {
  /** Which one it is now: the service is asked from the first time on. */
  now(): OriginsNow;
  /** The model of `opening` and of `origins`. */
  make(deps: Omit<SalonModelDeps, 'other'>, params: RouteParams): BrowseModel;
  /** The line at the foot of today's rail, when this device had the years and the home server is silent. */
  foot(): (() => string) | undefined;
  /** What Back brings back is in another place than what is open: true, and it opens there. */
  goTo(saved: unknown): boolean;
  /** Another list is drawn: nothing is asked any more, until `now` is. */
  leave(): void;
  dispose(): void;
}

const part = lazyPart(() => import('./origins-model.ts'));

/** In the chunk of the two rails: the line is of today's. */
const AWAY = {
  en: 'Your home server doesn’t answer. The years come back with it.',
  fr: 'Le serveur de la maison ne répond pas. Les années reviendront avec lui.',
} as const;

const nothing = (): undefined => undefined;

/** A rail that loads, and does nothing else. */
const loadingRail = (): SalonRailModel => ({
  rail: writable<RailState<SalonRailEntry>>({ s: 'loading' }),
  selected: writable(null),
  notes: writable([]),
  waiting: writable([]),
  failing: writable(null),
  ask: nothing,
  askedId: () => null,
  under: nothing,
  show: nothing,
  select: nothing,
  focus: nothing,
  touch: nothing,
  retry: () => true,
  canHide: () => false,
  hide: nothing,
  start: nothing,
  dispose: nothing,
});

/** The entry that was open, in what the rail by language leaves behind. */
function originIn(saved: unknown): string | undefined {
  const origin = (saved as { readonly origin?: unknown } | null | undefined)?.origin;
  return typeof origin === 'string' ? origin : undefined;
}

/** `changed`: what `now` says may be another one. */
export function createOriginsStage(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  lists: NonNullable<SalonModelDeps['salon']['origins']>,
  changed: () => void,
): OriginsStage {
  const { kind } = section;
  let visit: OriginRailVisit | null = null;
  let stop: Unsubscribe | undefined;
  /** Where it opens: the entry left last, here or at the section's last visit. */
  let at = originIn(shared.visits[kind]);
  let isLost = false;

  const isReady = (): boolean => visit?.state.get().s === 'ready';

  function open(): OriginRailVisit {
    const opened = lists.rails[kind].open(at ?? null);
    visit = opened;
    stop = opened.state.subscribe(changed);
    return opened;
  }

  function leave(): void {
    const state = visit?.state.get();
    if (state?.s === 'ready') at = state.rail.open?.id ?? at;
    stop?.();
    visit?.close();
    visit = null;
  }

  function load(): void {
    part.load().catch(() => {
      isLost = true;
      changed();
    });
  }
  const stopPart = part.views.subscribe(changed);

  return {
    now() {
      if (ctx.ui.mode.get() !== 'tv') {
        leave();
        return 'today';
      }
      const { s } = (visit ?? open()).state.get();
      if (s !== 'ready') return s === 'asking' ? 'opening' : 'today';
      if (part.views.get() !== null) return 'origins';
      if (isLost) return 'today';
      load();
      return 'opening';
    },

    make(deps, params) {
      const models = part.views.get();
      if (models !== null && visit !== null && isReady()) {
        return models.createOriginsModel(ctx, shared, section, deps, { lists, visit }, params);
      }
      // It keeps no place of its own, and leaves those that are there.
      const aside = { ...shared, visits: {} };
      const waits = {
        name: 'origins',
        makeRail: loadingRail,
        follow: writable(null),
        readingOf: () => null,
      } as const;
      return createSalonModel(ctx, aside, section, { ...deps, other: waits }, {});
    },

    foot() {
      const state = visit?.state.get();
      return state?.s === 'today' && state.isAway
        ? () => AWAY[ctx.i18n.translator.get().locale]
        : undefined;
    },

    goTo(saved) {
      const origin = originIn(saved);
      const state = visit?.state.get();
      if (origin === undefined || state === undefined || state.s === 'today') return false;
      if (origin === (state.s === 'ready' ? state.rail.open?.id : at)) return false;
      leave();
      at = origin;
      open();
      return true;
    },

    leave,
    dispose() {
      stopPart();
      leave();
    },
  };
}
