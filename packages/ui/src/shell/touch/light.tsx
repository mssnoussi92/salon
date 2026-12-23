// The lamp's light on the phone and the Fold (UI-13c; 05 §2.2, §2.12). Its place is the route's
// (`touchLight`): a class, of the light's own layer and of the title's line, whose ground repeats it.
// Its colours and its strength are the stage's: two attributes of the root element that pick one of the
// ready-made variants of tokens.css. A route that names no place has no light, nor has the player while
// something plays.
import type { ReadableStore } from '@salon/core/ports';
import { useLayoutEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import type { StageControl } from '../stage/types.ts';
import type { TouchLight } from '../types.ts';
import { useStore } from '../use-store.ts';
import styles from './touch.module.css';

const PLACE: Readonly<Record<TouchLight, string | undefined>> = {
  home: styles.atHome,
  films: styles.atHome,
  series: styles.atHome,
  section: styles.atSection,
  player: styles.atPlayer,
};

export interface LightProps {
  readonly stage: StageControl;
  /** The top screen's route's word. */
  readonly word: ReadableStore<TouchLight | null>;
}

/** The class of the light's place when the lamp is lit here, else undefined. */
export function useLightPlace({ stage, word }: LightProps): string | undefined {
  const at = useStore(word);
  const { light } = useStore(stage.now);
  return at === null || light === 'off' ? undefined : PLACE[at];
}

/** The light's one layer, over the wall and behind the page; the root's attributes stand with it. */
export function LightLayer(props: LightProps) {
  const place = useLightPlace(props);
  const { light, lamp } = useStore(props.stage.now);
  const lit = place !== undefined;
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
  return lit ? <div class={cx(styles.light, place)} aria-hidden="true" /> : null;
}
