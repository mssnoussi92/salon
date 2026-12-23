// Who is heard (UI-13b design; DESIGN.md §2): each `use…` hook of the stage holds a claim, and of the
// claims of one part the innermost that says something wins. No scope and no screen key: a covered
// screen's view is unmounted, so its claims are gone with it. Framework-free.
import { writable } from '@salon/core/ports';
import type { Claims } from './types.ts';

interface Place<T> {
  value: T | null;
}

export function createClaims<T>(): Claims<T> {
  const heard = writable<T | null>(null);
  /** In the order they were taken: a parent's before its children's (use-stage.ts). */
  let places: readonly Place<T>[] = [];
  const settle = (): void => {
    let last: T | null = null;
    for (const { value } of places) if (value !== null) last = value;
    heard.set(last);
  };
  return {
    get: () => heard.get(),
    subscribe: (listener) => heard.subscribe(listener),
    claim() {
      const place: Place<T> = { value: null };
      places = [...places, place];
      return {
        say(value) {
          place.value = value;
          settle();
        },
        leave() {
          places = places.filter((p) => p !== place);
          settle();
        },
      };
    },
  };
}
