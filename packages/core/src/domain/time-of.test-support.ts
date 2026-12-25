// How long a piece of work takes, for a test whose limit is under a second (CHORE-FLAKE-21).

/**
 * In ms: once, and twice more when it took `limit` or longer, for the fastest. A busy machine can stop
 * a process for longer than its few milliseconds of work; work that is too slow is so each time.
 */
export function timeOf(limit: number, work: () => void): number {
  let fastest = Infinity;
  for (let tries = 0; tries < 3 && fastest >= limit; tries += 1) {
    const start = Date.now();
    work();
    fastest = Math.min(fastest, Date.now() - start);
  }
  return fastest;
}
