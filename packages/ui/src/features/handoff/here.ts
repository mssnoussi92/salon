// Which devices receive accounts, and how they call themselves (AND-03e; 05 §4.1, §4.3): a TV, and in the
// Android app a phone and a tablet too. The app has a storage of its own, so a phone whose browser holds the
// accounts sends them to the app on that same phone. The words of S04 that say "this TV" have another there.
// On the web the two tests below are about a TV alone, so the build leaves the app's part out (assets.d.ts).
import type { UiMode } from '@salon/core/ports';
import type { Translator } from '../../i18n/types.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';

/** This device offers **Receive**: the entries of 05 §4.3 "Where it's offered". */
export const receives = (mode: UiMode): boolean =>
  mode === 'tv' || (import.meta.env.SALON_ANDROID && mode === 'touch');

/** What a TV and a phone say differently: `handoff.receive.…` and `handoff.here.…`. */
type Place =
  | 'open'
  | 'title'
  | 'waiting'
  | 'qr'
  | 'unreadable'
  | 'choose.one'
  | 'choose.many'
  | 'updates'
  | 'stays'
  | 'kept'
  | 'leave.sentence';

export type PlaceWords = (name: Place) => string;

export function placeWords(mode: UiMode, { t }: Pick<Translator, 't'>): PlaceWords {
  return import.meta.env.SALON_ANDROID && mode === 'touch'
    ? (name) => t(`handoff.here.${name}`)
    : (name) => t(`handoff.receive.${name}`);
}

/** A sentence may say "this phone": not on a tablet, nor on the Fold opened. */
export const useIsPhone = (mode: UiMode): boolean => useTouchLayout(mode) !== 'tablet';
