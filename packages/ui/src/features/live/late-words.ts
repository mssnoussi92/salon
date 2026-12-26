// What loads, said on a wall or over a grid (05 §4.15.1) by every look of Live TV, Movies and Series.
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';

/** What loads is said after this long, as the kit's line does (05 §4.15.1). */
const LOADING_MS = 500;

/** What loads (`words`), once it takes a while; null otherwise. */
export function useLateWords(words: string | null): string | null {
  const { clock } = useApp();
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    setLate(null);
    return words === null ? undefined : clock.after(LOADING_MS, () => setLate(words));
  }, [clock, words]);
  return late === words ? words : null;
}
