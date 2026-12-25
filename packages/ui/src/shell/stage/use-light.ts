// The lamp's colours and its strength (UI-13b, UI-13c; 05 §2.2, §2.12): two attributes of the root
// element, which pick one of the ready-made variants of tokens.css. One light at a time: they stand while
// a frame draws a lamp, and go with it.
import { useLayoutEffect } from 'preact/hooks';
import type { Stage } from './types.ts';

export function useLight(lit: boolean, { light, lamp }: Stage): void {
  useLayoutEffect(() => {
    if (!lit) return undefined;
    const { dataset } = document.documentElement;
    dataset.light = light;
    dataset.lamp = lamp;
    return () => {
      delete dataset.light;
      delete dataset.lamp;
    };
  }, [lit, light, lamp]);
}
