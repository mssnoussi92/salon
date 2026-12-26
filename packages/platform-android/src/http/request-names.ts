// The names that `http.abort` takes (ports/native.ts: "never used twice"): a random beginning for each
// thread of each page, then a number, so a page loaded again never names a request of the one before.

/** `random`: a few bytes of `crypto.getRandomValues`. */
export function createRequestNames(random: Uint8Array): () => string {
  const start = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
  let count = 0;
  return () => {
    count += 1;
    return `${start}-${String(count)}`;
  };
}
