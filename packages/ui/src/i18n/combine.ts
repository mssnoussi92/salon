// How the aggregators `en.ts` and `fr.ts` join the parts (07 §7.2 rule 4): each area keeps its
// strings in its own `messages.en.ts` and `messages.fr.ts`, so two features never edit the same
// file. A spread would let a later part silently replace an earlier part's key; this refuses it.

type UnionToIntersection<U> = (U extends unknown ? (part: U) => void : never) extends (
  all: infer I,
) => void
  ? I
  : never;

/** One object type with every part's keys. */
type Combined<P extends readonly object[]> = {
  readonly [K in keyof UnionToIntersection<P[number]>]: UnionToIntersection<P[number]>[K];
};

/** The parts as one catalogue. Throws when two parts have the same key: tests load both catalogues. */
export function combine<P extends readonly object[]>(...parts: P): Combined<P> {
  const all: Record<string, unknown> = {};
  for (const part of parts) {
    for (const [key, value] of Object.entries(part)) {
      if (Object.prototype.hasOwnProperty.call(all, key)) {
        throw new Error(`i18n: two catalogue parts have the key "${key}"`);
      }
      all[key] = value;
    }
  }
  // Every key of every part was copied, so this is the intersection of the parts.
  return all as Combined<P>;
}
