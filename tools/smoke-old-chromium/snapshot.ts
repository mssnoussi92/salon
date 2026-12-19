// The pinned Chromium 79 build for the engine-floor checks (GZ-04 GT-1, then QA-05; docs/04 §6.6).
// An official Chromium snapshot (the M79 branch point), downloaded once into the user's cache,
// never into the repository. Source, revision and sha256 are recorded in docs/toolchain-lock.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tildify } from './report.ts';

export interface Snapshot {
  /** `chrome --version` of the unpacked build. */
  readonly version: string;
  /** Chromium commit position; also the folder name in the bucket and in the cache. */
  readonly revision: string;
  readonly url: string;
  readonly bytes: number;
  /** sha256 of the zip, hex. Computed on 2026-12-08; the bucket's md5 matched (toolchain-lock). */
  readonly sha256: string;
}

/** Chromium 79.0.3945.0, r706915 (commit e4635fff7def…), Linux x64, from 2019-10-17. */
export const CHROMIUM_79: Snapshot = {
  version: '79.0.3945.0',
  revision: '706915',
  url: 'https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/706915/chrome-linux.zip',
  bytes: 124_023_517,
  sha256: '647c9f1a9be953a7bdbcb59ec52fece3ef192945a674443114572e98b56b7e59',
};

/** `~/.cache/salon/chromium-79/<revision>/`: outside the repository on purpose. */
export function defaultCacheDir(snapshot: Snapshot = CHROMIUM_79, home = homedir()): string {
  return join(home, '.cache', 'salon', 'chromium-79', snapshot.revision);
}

/** The browser binary inside an unpacked snapshot. */
export function chromeBinary(dir: string): string {
  return join(dir, 'chrome-linux', 'chrome');
}

export type Fetch = (url: string) => Promise<Response>;
/** Unpacks the zip at `zip` into the folder `into`. */
export type Extract = (zip: string, into: string) => void;

/** The system `unzip` (present on the laptop and on GitHub's ubuntu-24.04 runners). */
const unzip: Extract = (zip, into) => {
  execFileSync('unzip', ['-q', '-o', zip, '-d', into], { stdio: ['ignore', 'ignore', 'inherit'] });
};

/** Streams `url` into the file `dest`; returns the sha256 (hex) and size of what arrived. */
export async function download(
  url: string,
  dest: string,
  fetchImpl: Fetch,
): Promise<{ sha256: string; bytes: number }> {
  const response = await fetchImpl(url);
  if (!response.ok || response.body === null) {
    throw new Error(`download of ${url} failed: HTTP ${response.status}`);
  }
  const hash = createHash('sha256');
  let bytes = 0;
  await pipeline(
    Readable.fromWeb(response.body),
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        bytes += chunk.length;
        yield chunk;
      }
    },
    createWriteStream(dest),
  );
  return { sha256: hash.digest('hex'), bytes };
}

export interface EnsureOptions {
  readonly snapshot?: Snapshot;
  readonly dir?: string;
  readonly fetch?: Fetch;
  readonly extract?: Extract;
  readonly log?: (line: string) => void;
}

/**
 * Returns the path of the Chromium 79 binary, downloading and unpacking the snapshot first if
 * the cache doesn't hold a verified copy. The zip must match the pinned size and sha256 before
 * it is unpacked; on a mismatch it is deleted and nothing runs.
 */
export async function ensureSnapshot(options: EnsureOptions = {}): Promise<string> {
  const snapshot = options.snapshot ?? CHROMIUM_79;
  const dir = options.dir ?? defaultCacheDir(snapshot);
  const log = options.log ?? (() => undefined);
  const chrome = chromeBinary(dir);
  const marker = join(dir, 'verified-sha256');
  if (
    existsSync(chrome) &&
    existsSync(marker) &&
    readFileSync(marker, 'utf8').trim() === snapshot.sha256
  ) {
    return chrome;
  }

  mkdirSync(dir, { recursive: true });
  rmSync(marker, { force: true });
  const zip = join(dir, 'chrome-linux.zip.part');
  const megabytes = Math.round(snapshot.bytes / 1_000_000);
  log(
    `downloading Chromium ${snapshot.version} (r${snapshot.revision}, ${megabytes} MB) once into ${tildify(dir)}`,
  );
  const got = await download(snapshot.url, zip, options.fetch ?? fetch);
  if (got.sha256 !== snapshot.sha256 || got.bytes !== snapshot.bytes) {
    rmSync(zip, { force: true });
    throw new Error(
      `the download doesn't match the pin: ${got.bytes} bytes, sha256 ${got.sha256}; ` +
        `expected ${snapshot.bytes} bytes, sha256 ${snapshot.sha256}`,
    );
  }
  rmSync(join(dir, 'chrome-linux'), { recursive: true, force: true });
  try {
    (options.extract ?? unzip)(zip, dir);
  } finally {
    rmSync(zip, { force: true });
  }
  if (!existsSync(chrome))
    throw new Error(`the snapshot has no chrome-linux/chrome (in ${tildify(dir)})`);
  writeFileSync(marker, `${snapshot.sha256}\n`);
  log(`verified sha256 ${snapshot.sha256} and unpacked`);
  return chrome;
}
