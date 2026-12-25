// How long a piece of work takes, for a test that sets it a limit (CHORE-FLAKE-21). By the clock, a
// busy machine's work for others counts too: 0.7 s of it took 4 s, and the limit was 3. This is never
// more than the clock says, so work that has become too slow fails as before.

/** Node's own, which core doesn't know: it runs in browsers. In microseconds. */
interface CpuUsage {
  readonly user: number;
  readonly system: number;
}
const { process } = globalThis as unknown as {
  readonly process: { threadCpuUsage(since?: CpuUsage): CpuUsage };
};

/** Starts now. What it gives says, in ms, how much of the processor's time this thread has had since. */
export function processorTime(): () => number {
  const start = process.threadCpuUsage();
  return () => {
    const { user, system } = process.threadCpuUsage(start);
    return (user + system) / 1_000;
  };
}
