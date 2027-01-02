// The film database beside the indexes (CMP-06; US-73 AC3, AC6): on, off, and without its notice; and a
// build that starts once it has given the machine back. No worker runs here, and nothing is asked.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IndexId } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanionConfig } from '../../config.ts';
import { createTmdbKey } from '../../tmdb-key.ts';
import { item, putIndex } from '../search-index/index.test-support.ts';
import { createIndexFiles } from '../search-index/index-files.ts';
import type { BuildInput, IndexFiles, RunningBuild } from '../search-index/types.ts';
import { createFilmDatabase, startAfterPause } from './index.ts';
import type { createStartStretch, StartStretch } from './run-stretch.ts';
import { testClock, TOKEN } from './tmdb.test-support.ts';

const A = 'a'.repeat(32) as IndexId;

let base: string;
let dir: string;
let files: IndexFiles;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-films-'));
  dir = join(base, 'index');
  mkdirSync(dir);
  files = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: Date.now });
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function setup({ isOn = true, hasNotice = true } = {}) {
  const keyFile = join(base, 'tmdb.token');
  writeFileSync(keyFile, `${TOKEN}\n`);
  const tokens: (string | undefined)[] = [];
  const startStretch: StartStretch = ({ token }) => {
    tokens.push(token);
    return { ended: Promise.resolve('broken-off'), stop: () => undefined };
  };
  /** What its worker's messages go to. */
  let told: Parameters<typeof createStartStretch>[0]['files'] = files;
  const warn = vi.fn();
  const noted: string[] = [];
  const note = (what: string) => (): void => void noted.push(what);
  const films = createFilmDatabase({
    config: { index: { dir } as CompanionConfig['index'] },
    key: isOn ? createTmdbKey(keyFile) : undefined,
    ...{ hasNotice, files, clock: testClock() },
    stretchesOf: (deps) => {
      told = deps.files;
      return startStretch;
    },
    log: { info: () => undefined, warn },
    people: {
      makeRoom: note('room'),
      stretchStarts: note('starts'),
      stretchEnds: note('ends'),
    },
  });
  return { films, tokens, warn, noted, told };
}
const tmdb = (...path: string[]) => join(base, 'tmdb', ...path);

describe('the film database', () => {
  it('on: it makes its folder, and asks with the key, without the line end of its file', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const { films, tokens } = setup();
    await films.open();
    expect(existsSync(tmdb())).toBe(true);
    expect(tokens).toEqual([TOKEN]);
    await films.close();
  });

  it('a stretch has the room of the actors’ pages as it starts, and at each file that it writes again', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const { films, noted, told } = setup();
    await films.open();
    await vi.waitFor(() => expect(noted).toEqual(['starts', 'ends']));
    const fill = vi.spyOn(files, 'fill').mockResolvedValue();
    await told.fill(A, { builtAt: 1, filledAt: 2 });
    expect(noted).toEqual(['starts', 'ends', 'room']);
    expect(fill).toHaveBeenCalledWith(A, { builtAt: 1, filledAt: 2 });
    await films.close();
  });

  it('without the notice in About no key leaves the disk, and what is kept goes on ageing', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    mkdirSync(tmdb());
    writeFileSync(tmdb('answers.bin'), '');
    const { films, tokens } = setup({ hasNotice: false });
    await films.open();
    expect(tokens).toEqual([undefined]);
    await films.close();
  });

  it('on, and its worker always breaks off: what can’t be kept goes all the same', async () => {
    mkdirSync(tmdb());
    // No format of ours: its age can't be read.
    for (const name of ['titles.bin', 'answers.bin']) writeFileSync(tmdb(name), 'of another time');
    const { films } = setup();
    await films.open();
    await films.close();
    expect(readdirSync(tmdb())).toEqual([]);
  });

  it('off: all that came from it is deleted at the start, and nothing else', async () => {
    const B = 'b'.repeat(32) as IndexId;
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await putIndex(files, B, [item('movie', '1', 'Quill')]);
    // As fill-file.ts leaves it: which files hold some, its header says.
    writeFileSync(join(dir, `${A}.fill`), 'filled');
    await files.fill(A, { builtAt: files.get(A)?.builtAt ?? 0, filledAt: Date.now() });
    mkdirSync(tmdb());
    for (const name of ['titles.bin', 'titles.bin.part', 'answers.bin', 'answers.bin.part']) {
      writeFileSync(tmdb(name), '');
    }
    const { films, tokens, warn } = setup({ isOn: false });
    await films.open();
    expect(existsSync(tmdb())).toBe(false);
    expect(readdirSync(dir)).toEqual([`${B}.rows`]);
    await films.pause();
    films.resume(B);
    await films.close();
    expect(tokens).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    // And the next start has nothing to do.
    await setup({ isOn: false }).films.open();
  });

  it('off, and the disk refuses: the companion starts, and says it', async () => {
    mkdirSync(tmdb('answers.bin'), { recursive: true });
    const { films, warn } = setup({ isOn: false });
    await films.open();
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).not.toContain(base);
  });
});

describe('a build that waits for the film database', () => {
  const input = { partFile: '/index/a.part' } as BuildInput;
  function waiting() {
    let giveBack = (): void => undefined;
    const pause = () => new Promise<void>((resolve) => (giveBack = resolve));
    const build: RunningBuild = { ended: Promise.resolve('stopped'), stop: vi.fn() };
    const startBuild = vi.fn(() => build);
    const forget = vi.fn(() => Promise.resolve());
    const running = startAfterPause(startBuild, pause, forget)(input, () => undefined);
    return { running, build, startBuild, forget, giveBack: () => giveBack() };
  }

  it('starts when the machine is there, and is stopped like any other', async () => {
    const { running, build, startBuild, giveBack } = waiting();
    await Promise.resolve();
    expect(startBuild).not.toHaveBeenCalled();
    giveBack();
    await running.ended;
    expect(startBuild).toHaveBeenCalledOnce();
    running.stop();
    expect(build.stop).toHaveBeenCalledOnce();
  });

  it('stopped before that, it never starts, and leaves no part', async () => {
    const { running, startBuild, forget, giveBack } = waiting();
    running.stop();
    giveBack();
    expect(await running.ended).toBe('stopped');
    expect(startBuild).not.toHaveBeenCalled();
    expect(forget).toHaveBeenCalledWith('/index/a.part');
  });
});
