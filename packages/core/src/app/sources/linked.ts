// One signal for a request that several things may end: its screen, its session, a limit of time.

/** A signal that aborts when one of `signals` does; `unlink` stops listening to them. */
export function linked(signals: readonly (AbortSignal | undefined)[]): {
  readonly signal: AbortSignal;
  readonly unlink: () => void;
} {
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const own = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  for (const signal of own) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', abort, { once: true });
  }
  return {
    signal: controller.signal,
    unlink: () => {
      for (const signal of own) signal.removeEventListener('abort', abort);
    },
  };
}
