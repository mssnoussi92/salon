// AND-00 (never merged), part 6: ten beats a second on a thread of the page that nothing uses. When the
// page stands still, this says whether its whole process did.
'use strict';

const EVERY = 100;
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  if (now - last > EVERY + 200)
    self.postMessage({ ms: Math.round(now - last - EVERY), at: Date.now() });
  last = now;
}, EVERY);
