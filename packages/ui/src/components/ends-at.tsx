// EndsAt (UI-13a; 05 §2.15): "Ends at 22:06", the same words for a film and a live programme, on every
// device. The hour is the device's clock plus what is left, and it is read again at each minute.
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { useRef } from 'preact/hooks';
import { useTranslator } from '../i18n/use-translator.ts';
import { useApp } from '../shell/context.ts';
import { useStore } from '../shell/use-store.ts';
import { UTILITY_CLASSES } from '../styles/index.ts';

const MINUTE_MS = 60_000;

/** One tick per clock, however many hours a screen shows: it runs while one of them is there. */
const ticks = new WeakMap<Clock, ReadableStore<number>>();

/** The clock's time, new at each full minute. */
export function minuteOf(clock: Clock): ReadableStore<number> {
  const known = ticks.get(clock);
  if (known !== undefined) return known;
  const minute = writable(clock.now());
  let readers = 0;
  let stop: Unsubscribe | undefined;
  const arm = (): void => {
    stop = clock.after(MINUTE_MS - (clock.now() % MINUTE_MS), () => {
      minute.set(clock.now());
      arm();
    });
  };
  const tick: ReadableStore<number> = {
    get: () => minute.get(),
    subscribe(listener) {
      const off = minute.subscribe(listener);
      readers += 1;
      if (readers === 1) arm();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        off();
        readers -= 1;
        if (readers === 0) stop?.();
      };
    },
  };
  ticks.set(clock, tick);
  return tick;
}

export interface EndsAtProps {
  /** When it ends, epoch ms: a live programme's. */
  readonly endsAt?: number;
  /** What is left of it, in ms: a film's. */
  readonly leftMs?: number;
  /** Not running: what is left stays the same, so the hour moves on with the clock. */
  readonly paused?: boolean;
}

/** Nothing for an unknown length (05 §2.15: "no hour, and nothing in its place"). */
export function EndsAt({ endsAt, leftMs, paused = false }: EndsAtProps) {
  const { t, format } = useTranslator();
  const { clock } = useApp();
  useStore(minuteOf(clock));
  // Running, the hour stays where it was when `leftMs` was read: the clock and what is left move alike.
  const read = useRef({ leftMs, paused, at: clock.now() });
  if (paused || read.current.leftMs !== leftMs || read.current.paused) {
    read.current = { leftMs, paused, at: clock.now() };
  }
  const known = leftMs !== undefined && Number.isFinite(leftMs) && leftMs > 0;
  const end = endsAt ?? (known ? read.current.at + leftMs : undefined);
  if (end === undefined || !Number.isFinite(end)) return null;
  return (
    <span class={UTILITY_CLASSES.tabularNums}>{t('components.endsat', format.time(end))}</span>
  );
}
