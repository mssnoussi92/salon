import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHROMIUM_79,
  chromeBinary,
  defaultCacheDir,
  download,
  ensureSnapshot,
  type Extract,
  type Snapshot,
} from './snapshot.ts';

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'salon-snapshot-test-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ZIP = Buffer.from('a fake zip for the test');
const FAKE: Snapshot = {
  version: '79.0.0.0',
  revision: '1',
  url: 'https://snapshots.example/Linux_x64/1/chrome-linux.zip',
  bytes: ZIP.length,
  sha256: createHash('sha256').update(ZIP).digest('hex'),
};

/** A fetch that serves `body` and counts its calls. */
function fakeFetch(body: Buffer, status = 200) {
  const calls: string[] = [];
  return {
    calls,
    fetch: (url: string) => {
      calls.push(url);
      return Promise.resolve(
        new Response(status === 200 ? new Uint8Array(body) : null, { status }),
      );
    },
  };
}

/** An extractor that "unpacks" a chrome binary next to the zip and remembers what it read. */
const fakeExtract: Extract = (zip, into) => {
  expect(readFileSync(zip)).toEqual(ZIP);
  mkdirSync(join(into, 'chrome-linux'), { recursive: true });
  writeFileSync(join(into, 'chrome-linux', 'chrome'), '#!/bin/sh\n');
};

describe('the pin', () => {
  it('is Chromium 79 from the official snapshot bucket, with a sha256', () => {
    expect(CHROMIUM_79.version).toMatch(/^79\./);
    expect(CHROMIUM_79.url).toBe(
      `https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/${CHROMIUM_79.revision}/chrome-linux.zip`,
    );
    expect(CHROMIUM_79.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('lives in ~/.cache/salon/chromium-79/<revision>/, outside the repository', () => {
    expect(defaultCacheDir(CHROMIUM_79, '/home/USER')).toBe(
      '/home/USER/.cache/salon/chromium-79/706915',
    );
    expect(chromeBinary('/c')).toBe('/c/chrome-linux/chrome');
  });
});

describe('download', () => {
  it('streams the body to a file and hashes it', async () => {
    const dest = join(tempDir(), 'file');
    const { fetch } = fakeFetch(ZIP);
    await expect(download(FAKE.url, dest, fetch)).resolves.toEqual({
      sha256: FAKE.sha256,
      bytes: ZIP.length,
    });
    expect(readFileSync(dest)).toEqual(ZIP);
  });

  it('fails on an HTTP error', async () => {
    const { fetch } = fakeFetch(ZIP, 404);
    await expect(download(FAKE.url, join(tempDir(), 'file'), fetch)).rejects.toThrow('HTTP 404');
  });
});

describe('ensureSnapshot', () => {
  it('downloads, verifies and unpacks once, then reuses the cache', async () => {
    const dir = join(tempDir(), 'cache', FAKE.revision);
    const { calls, fetch } = fakeFetch(ZIP);
    const lines: string[] = [];
    const options = {
      snapshot: FAKE,
      dir,
      fetch,
      extract: fakeExtract,
      log: (line: string) => lines.push(line),
    };

    await expect(ensureSnapshot(options)).resolves.toBe(join(dir, 'chrome-linux', 'chrome'));
    expect(calls).toEqual([FAKE.url]);
    expect(readdirSync(dir).sort()).toEqual(['chrome-linux', 'verified-sha256']);
    expect(lines[0]).toContain('downloading Chromium 79.0.0.0 (r1, 0 MB) once into');
    expect(lines[1]).toBe(`verified sha256 ${FAKE.sha256} and unpacked`);

    await expect(ensureSnapshot(options)).resolves.toBe(join(dir, 'chrome-linux', 'chrome'));
    expect(calls).toHaveLength(1);
  });

  it('downloads again when the marker is missing or names another build', async () => {
    const dir = tempDir();
    const { calls, fetch } = fakeFetch(ZIP);
    await ensureSnapshot({ snapshot: FAKE, dir, fetch, extract: fakeExtract });
    writeFileSync(join(dir, 'verified-sha256'), 'something else\n');
    await ensureSnapshot({ snapshot: FAKE, dir, fetch, extract: fakeExtract });
    rmSync(join(dir, 'verified-sha256'));
    await ensureSnapshot({ snapshot: FAKE, dir, fetch, extract: fakeExtract });
    expect(calls).toHaveLength(3);
  });

  it('deletes a download that does not match the pin and unpacks nothing', async () => {
    const dir = tempDir();
    const { fetch } = fakeFetch(Buffer.from('tampered'));
    let extracted = false;
    const extract: Extract = () => {
      extracted = true;
    };
    await expect(ensureSnapshot({ snapshot: FAKE, dir, fetch, extract })).rejects.toThrow(
      /doesn't match the pin: 8 bytes, sha256 [0-9a-f]{64}; expected 23 bytes/,
    );
    expect(extracted).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('fails when the archive holds no chrome binary, and keeps no zip', async () => {
    const dir = tempDir();
    const { fetch } = fakeFetch(ZIP);
    await expect(
      ensureSnapshot({ snapshot: FAKE, dir, fetch, extract: () => undefined }),
    ).rejects.toThrow('the snapshot has no chrome-linux/chrome');
    expect(existsSync(join(dir, 'chrome-linux.zip.part'))).toBe(false);
    expect(existsSync(join(dir, 'verified-sha256'))).toBe(false);
  });
});
