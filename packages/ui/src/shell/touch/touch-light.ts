// The lamp's light on the phone and the Fold (UI-13c; 05 §2.2, §2.12). Its place is the route's
// (`touchLight`): a class of the frame, which the light's own layer and the ground of the title's line
// read. Its colours and its strength are the stage's: two attributes of the root element that pick one
// of the ready-made variants of tokens.css. A route that names no place has no light, nor has the
// player while something plays.
import { derived, type ReadableStore } from '@salon/core/ports';
import { useLayoutEffect } from 'preact/hooks';
import { PLAIN_STAGE } from '../stage/stage-store.ts';
import type { StageControl, StageSpec } from '../stage/types.ts';
import type { TouchLight } from '../types.ts';
import { useStore } from '../use-store.ts';
import styles from './touch.module.css';

/** What a route's word says to the stage: its colours when it is one, and none in the player. */
export function stageOfTouch(
  word: ReadableStore<TouchLight | null>,
): ReadableStore<StageSpec | null> {
  return derived([word], ([at]) => {
    if (at === 'player') return { ...PLAIN_STAGE, light: 'off' };
    return at === 'films' || at === 'series' ? { ...PLAIN_STAGE, light: at } : null;
  });
}

const PLACE: Readonly<Record<TouchLight, string | undefined>> = {
  home: styles.atHome,
  films: styles.atHome,
  series: styles.atHome,
  section: styles.atSection,
  player: styles.atPlayer,
};

/** The frame's class when the lamp is lit here, else undefined; and the root's attributes with it. */
export function useTouchLight(
  stage: StageControl,
  word: ReadableStore<TouchLight | null>,
  touch: boolean,
): string | undefined {
  const at = useStore(word);
  const { light, lamp } = useStore(stage.now);
  const lit = touch && at !== null && light !== 'off';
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
  return lit ? PLACE[at] : undefined;
}
