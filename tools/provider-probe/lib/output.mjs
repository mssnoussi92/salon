// Writes one run folder: <base>/<UTC yyyymmdd-hhmmss>/ (0700) with files (0600).
// Callers pass texts that already went through the leak guard.

import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

export function runStamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}`;
}

/** @param {Record<string,string>} files name -> text */
export function writeRun(baseDir, date, files) {
  mkdirSync(baseDir, { recursive: true, mode: 0o700 });
  const stamp = runStamp(date);
  let name = stamp;
  let dir;
  for (let i = 2; ; i++) {
    dir = join(baseDir, name);
    try {
      mkdirSync(dir, { mode: 0o700 });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' || i > 50) throw e;
      name = `${stamp}-${i}`;
    }
  }
  chmodSync(dir, 0o700);
  for (const [file, text] of Object.entries(files)) {
    const path = join(dir, file);
    writeFileSync(path, text, { mode: 0o600, flag: 'wx' });
    chmodSync(path, 0o600);
  }
  return { dir, name };
}
