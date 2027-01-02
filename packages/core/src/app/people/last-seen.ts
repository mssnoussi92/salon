// What the app's memory keeps of the actors (US-75, UI-23's B7), pure: the titles with their people and
// the actors with their cards that were seen last. Nothing of it is written anywhere (ADR-0024 §9.2).
import type { ItemKey, PersonId } from '../../domain/index.ts';
import type { CastMember, Person } from '../../ports/index.ts';
import type { Actor } from './actor.ts';
import type { CopyOfTitle, PeopleLimits } from './types.ts';

interface SeenTitle {
  readonly keys: ReadonlySet<ItemKey>;
  readonly people: readonly CastMember[];
}
interface SeenActor {
  readonly actor: Actor;
  /** When its films were asked for. */
  readonly at: number;
}

export interface LastSeen {
  /** A title seen before, by any of its copies: it is the last one seen now. */
  title(copies: readonly CopyOfTitle[]): readonly CastMember[] | undefined;
  addTitle(copies: readonly CopyOfTitle[], people: readonly CastMember[]): void;
  /** An actor seen before: as `title`. */
  actor(person: PersonId): SeenActor | undefined;
  addActor(seen: SeenActor): void;
  dropActor(seen: SeenActor): void;
  /** What a title says of somebody. */
  nameOf(person: PersonId): Person | null;
  /** Lets the oldest go, while there are too many. Nothing that is open. */
  keepFew(): void;
  drop(): void;
}

const isActor = (one: SeenTitle | SeenActor): one is SeenActor => 'actor' in one;

export function createLastSeen({ kept, maxCopies }: PeopleLimits): LastSeen {
  /** The last one at the end. */
  let all: readonly (SeenTitle | SeenActor)[] = [];
  const actors = (): readonly SeenActor[] => all.filter(isActor);

  function seeLast(one: SeenTitle | SeenActor): void {
    all = [...all.filter((other) => other !== one), one];
  }
  function letGo(one: SeenTitle | SeenActor): void {
    all = all.filter((other) => other !== one);
    if (isActor(one)) one.actor.drop();
  }

  function keepFew(): void {
    const canGo = (one: SeenTitle | SeenActor): boolean =>
      one !== all[all.length - 1] && !(isActor(one) && one.actor.isOpen());
    const isMuch = (): boolean =>
      actors().reduce((sum, { actor }) => sum + actor.size(), 0) > maxCopies;
    for (const one of all) if (all.length > kept && canGo(one)) letGo(one);
    for (const one of actors()) if (isMuch() && canGo(one)) letGo(one);
  }

  return {
    title(copies) {
      const found = all.find(
        (one): one is SeenTitle =>
          !isActor(one) && copies.some(({ itemKey }) => one.keys.has(itemKey)),
      );
      if (found !== undefined) seeLast(found);
      return found?.people;
    },
    addTitle(copies, people) {
      seeLast({ keys: new Set(copies.map(({ itemKey }) => itemKey)), people });
      keepFew();
    },
    actor(person) {
      const found = actors().find(({ actor }) => actor.person === person);
      if (found !== undefined) seeLast(found);
      return found;
    },
    addActor(seen) {
      seeLast(seen);
      keepFew();
    },
    dropActor: letGo,
    nameOf(person) {
      for (const one of all) {
        const found = isActor(one) ? undefined : one.people.find((each) => each.person === person);
        if (found !== undefined) return { name: found.name, hasPhoto: found.hasPhoto };
      }
      return null;
    },
    keepFew,
    drop() {
      for (const one of actors()) one.actor.drop();
      all = [];
    },
  };
}
