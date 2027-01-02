// The people of the titles that this app opened, and what the accounts have with them (US-75, UI-23): one
// service for the app (`People`, ./types.ts). ./cast.ts asks who plays in a title, ./actor.ts is an
// actor's page, ./last-seen.ts what stays in memory. Main thread.
import { toAppError } from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { SALON_READING } from '../salon/limits.ts';
import { createActor } from './actor.ts';
import { createAsking } from './asking.ts';
import { askCast } from './cast.ts';
import { createLastSeen } from './last-seen.ts';
import { PEOPLE } from './limits.ts';
import type { CastState, People, PeopleDeps, PeopleLimits } from './types.ts';

export function createPeople(deps: PeopleDeps): People {
  const { clock, log } = deps;
  const limits: PeopleLimits = { ...PEOPLE, ...deps.limits };
  const asking = createAsking(deps, limits.atOnce);
  const seen = createLastSeen(limits);
  /** The titles' pages that are open, and not answered. */
  const open = new Set<() => void>();

  return {
    castOf(kind, copies) {
      const known = seen.title(copies);
      const state = writable<CastState>(
        known === undefined ? { s: 'waiting' } : { s: 'ready', people: known },
      );
      const round = new AbortController();
      const ask = async (): Promise<void> => {
        const said = await askCast({ ...deps, asking }, kind, copies, round.signal);
        if (round.signal.aborted) return;
        if (said.s === 'ready') seen.addTitle(copies, said.people);
        state.set(said);
      };
      const stop =
        known === undefined
          ? clock.after(limits.standsMs, () => {
              ask().catch((caught: unknown) => {
                if (round.signal.aborted) return;
                log.warn('people: a title’s people failed', {
                  code: toAppError(caught, 'search').code,
                });
              });
            })
          : undefined;
      const close = (): void => {
        stop?.();
        round.abort();
        open.delete(close);
      };
      open.add(close);
      return {
        state: { get: () => state.get(), subscribe: (listener) => state.subscribe(listener) },
        close,
      };
    },

    actor(person) {
      const before = seen.actor(person);
      // The accounts get new films, and the home server sorts them.
      const isOld = before !== undefined && clock.now() - before.at > SALON_READING.keptForMs;
      const name = before?.actor.who() ?? seen.nameOf(person);
      if (before !== undefined && !isOld) return before.actor.open(name);
      if (before !== undefined) seen.dropActor(before);
      const actor = createActor(person, {
        ...deps,
        ...{ limits, asking },
        onDrawn: () => {
          seen.keepFew();
        },
      });
      const visit = actor.open(name);
      seen.addActor({ actor, at: clock.now() });
      return visit;
    },

    dispose() {
      for (const close of open) close();
      seen.drop();
    },
  };
}
