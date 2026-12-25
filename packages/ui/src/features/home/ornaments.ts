// Two neighbours without a picture never draw the same ornament (05 §2.11): the second takes the
// arrangement after its own. By what the records say: a picture that fails to load isn't foreseen.
import { ornamentOf, type OrnamentDrawing } from '../../components/ornament.tsx';

/** A card of a row, or what stands beside the row's first one. */
export interface Drawn<K> {
  readonly key: K;
  readonly title: string;
  /** It has a picture: no ornament. */
  readonly pictured: boolean;
}

/** The cards that take the next arrangement, by key. */
export function nextDrawings<K>(cards: readonly Drawn<K>[]): ReadonlySet<K> {
  const next = new Set<K>();
  let before: OrnamentDrawing | null = null;
  for (const { key, title, pictured } of cards) {
    if (pictured) {
      before = null;
      continue;
    }
    const own: OrnamentDrawing = ornamentOf(title);
    const same: boolean = own.way === before?.way && own.arrangement === before.arrangement;
    if (same) next.add(key);
    before = same ? ornamentOf(title, true) : own;
  }
  return next;
}
