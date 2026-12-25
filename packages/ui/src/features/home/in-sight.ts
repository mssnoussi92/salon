// Which rows are on the screen (UI-14; US-23 AC4: programmes "only for visible channels"). One observer
// for a group of rows; a browser without it (a test's) has them all in sight.
import { useEffect, useRef } from 'preact/hooks';

type RowRef = (element: HTMLElement | null) => void;

/** The `ref` of each row, by its key; `changed` hears the keys in sight, a new set at each change. */
export function useInSight(changed: (keys: ReadonlySet<string>) => void): (key: string) => RowRef {
  const latest = useRef(changed);
  latest.current = changed;
  const rows = useRef<{
    readonly refs: Map<string, RowRef>;
    readonly keys: Map<Element, string>;
    readonly seen: Set<string>;
    observer?: IntersectionObserver;
  }>({ refs: new Map(), keys: new Map(), seen: new Set() }).current;

  const see = (key: string, inSight: boolean): void => {
    if (inSight) rows.seen.add(key);
    else rows.seen.delete(key);
  };
  useEffect(() => () => rows.observer?.disconnect(), [rows]);

  return (key) => {
    let ref = rows.refs.get(key);
    if (ref === undefined) {
      let mine: HTMLElement | null = null;
      ref = (element) => {
        if (element !== null) {
          mine = element;
          rows.keys.set(element, key);
          if (typeof IntersectionObserver !== 'function') {
            see(key, true);
            latest.current(new Set(rows.seen));
            return;
          }
          rows.observer ??= new IntersectionObserver((entries) => {
            for (const entry of entries) {
              const of = rows.keys.get(entry.target);
              if (of !== undefined) see(of, entry.isIntersecting);
            }
            latest.current(new Set(rows.seen));
          });
          rows.observer.observe(element);
        } else if (mine !== null) {
          rows.observer?.unobserve(mine);
          rows.keys.delete(mine);
          see(key, false);
          mine = null;
        }
      };
      rows.refs.set(key, ref);
    }
    return ref;
  };
}
