// What the actors' pages have asked for (UI-23), in the benchmark of a pass (film-pass.ts): in its server
// this file stands for people.ts and for passes.ts. The film database's answers about people come from
// the stand-in, as many as are kept, and the first stretch starts once they are there: as after a week of
// pages. What is emptied later comes back at the real pace, 4 requests a second, as if somebody went from
// page to page without a pause.
import { Agent } from 'node:https';
import { GAP_MS } from '../src/modules/tmdb/client.ts';
import {
  createPeople as makePeople,
  KEEPS_BYTES,
  type People,
  type PeopleDeps,
} from '../src/modules/people/people.ts';
import {
  createPasses as makePasses,
  type Passes,
  type PassesDeps,
} from '../src/modules/tmdb/passes.ts';

/** Where the stand-in is (film-pass.ts writes it into the bundle). */
declare const FILM_SERVER: {
  readonly host: string;
  readonly port: number;
  readonly ca: string;
};
/** How much faster the time goes between two questions at first: 4 a second would take minutes. */
const FASTER = 500;
const LOOK_MS = 250;

const full = Promise.withResolvers<undefined>();

export function createPeople(deps: PeopleDeps): People {
  // The run without a film database.
  if (deps.key === undefined) return makePeople(deps);
  const { clock } = deps;
  let speed = FASTER;
  let [real, own] = [clock.monotonic(), 0];
  const monotonic = (): number => own + (clock.monotonic() - real) * speed;
  const people = makePeople({
    ...deps,
    clock: {
      ...clock,
      monotonic,
      after: (ms, fn) => clock.after(ms > GAP_MS ? ms : ms / speed, fn),
    },
    agent: new Agent({ keepAlive: true, maxSockets: 1, ...FILM_SERVER }),
  });
  const fill = async (): Promise<void> => {
    for (let film = 1; people.isOn(); film += 1) {
      if (people.bytes() < 0.97 * KEEPS_BYTES) {
        const cast = await people.castOf('movie', film);
        if (!cast.ok) throw new Error('fill-people: the stand-in says nothing');
        // One in eight opens the page of the first of them.
        const [first] = cast.value;
        if (film % 8 === 0 && first !== undefined) await people.personOf(first.person);
        continue;
      }
      if (speed === FASTER) {
        [own, real, speed] = [monotonic(), clock.monotonic(), 1];
        full.resolve(undefined);
      }
      await new Promise((resolve) =>
        clock.after(LOOK_MS, () => {
          resolve(undefined);
        }),
      );
    }
  };
  void fill();
  return people;
}

export function createPasses(deps: PassesDeps): Passes {
  const passes = makePasses(deps);
  return { ...passes, open: () => void full.promise.then(passes.open) };
}
