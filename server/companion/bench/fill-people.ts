// What the actors' pages have asked for (UI-23), in the benchmark of a pass (film-pass.ts): in its server
// this file stands for people.ts and for passes.ts. The film database's answers about people come from
// the stand-in, as many as are kept, and their photos; the first stretch starts once they are there: as
// after a week of pages. What is emptied later comes back at the real pace, 4 requests a second and as
// many photos as one device may ask for, as if somebody went from page to page without a pause.
import { Agent } from 'node:https';
import type { CastMember } from '@salon/core/ports';
import { GAP_MS } from '../src/modules/tmdb/client.ts';
import { PHOTOS_PER_MINUTE } from '../src/modules/people/module.ts';
import {
  createPeople as makePeople,
  KEEPS_BYTES,
  KEEPS_PHOTO_BYTES,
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
/** False: nothing is filled, and the stretch starts at once. */
declare const WITH_PEOPLE: boolean;
/** How much faster the time goes between two questions at first: 4 a second would take minutes. */
const FASTER = 500;
const LOOK_MS = 250;
const NEARLY = 0.97;
/** Films that nobody asks about for their cast alone. */
const WITH_PHOTOS = 1_000_000;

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
    photosFrom: FILM_SERVER,
  });
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      clock.after(ms, resolve);
    });
  const castOf = async (film: number): Promise<readonly CastMember[]> => {
    const cast = await people.castOf('movie', film);
    if (!cast.ok) throw new Error('fill-people: the stand-in says nothing');
    return cast.value;
  };
  /** Who plays in one film after another, until so much is kept. One in eight opens an actor's page. */
  let film = 0;
  const askCasts = async (untilBytes: number): Promise<void> => {
    while (people.isOn() && people.bytes() < untilBytes) {
      film += 1;
      const [first] = await castOf(film);
      if (film % 8 === 0 && first !== undefined) await people.personOf(first.person);
    }
  };
  let shown = WITH_PHOTOS;
  const askPhotos = async (untilBytes: number, gapMs: number): Promise<void> => {
    while (people.isOn() && people.bytes() < untilBytes) {
      shown += 1;
      for (const { person } of await castOf(shown)) {
        const photo = await people.photoOf(person, 'row');
        if (!photo.ok) throw new Error('fill-people: the stand-in has no photo');
        if (gapMs > 0) await pause(gapMs);
      }
    }
  };
  const fill = async (): Promise<void> => {
    const all = NEARLY * (KEEPS_BYTES + KEEPS_PHOTO_BYTES);
    await askCasts(NEARLY * KEEPS_BYTES);
    await askPhotos(all, 0);
    [own, real, speed] = [monotonic(), clock.monotonic(), 1];
    full.resolve(undefined);
    while (people.isOn()) {
      await Promise.all([askCasts(all), askPhotos(all, 60_000 / PHOTOS_PER_MINUTE)]);
      await pause(LOOK_MS);
    }
  };
  if (WITH_PEOPLE) void fill();
  else {
    speed = 1;
    full.resolve(undefined);
  }
  return people;
}

export function createPasses(deps: PassesDeps): Passes {
  const passes = makePasses(deps);
  return { ...passes, open: () => void full.promise.then(passes.open) };
}
