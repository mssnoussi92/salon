// The end of a build's worker (CHORE-CMP-20; DESIGN.md §6, B18): at once, but never while it makes a
// gzip or gunzip stream, which would end the companion's own process.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { createEndSwitch, createUnbroken, endWorker } from './worker-end.ts';

/** Both sides on one thread. Where the real worker's end never returns, this one throws. */
function sides() {
  const endSwitch = createEndSwitch();
  const terminate = vi.fn(() => Promise.resolve(0));
  const end = vi.fn((): never => {
    throw new Error('ended itself');
  });
  const checkRoom = vi.fn();
  return {
    terminate,
    end,
    checkRoom,
    unbroken: createUnbroken(endSwitch, { end, checkRoom }),
    stop: () => {
      endWorker({ terminate }, endSwitch);
    },
  };
}

describe('the end of a worker', () => {
  it('terminates it at once, a single time, when it makes no stream', () => {
    const { terminate, end, stop, unbroken } = sides();
    expect(unbroken(() => 'a stream')).toBe('a stream');
    expect(() =>
      unbroken(() => {
        throw new Error('no stream');
      }),
    ).toThrow('no stream');
    expect(terminate).not.toHaveBeenCalled();
    stop();
    stop();
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  });

  it.each([
    ['made', () => 'a stream'],
    [
      'refused',
      (): never => {
        throw new Error('no stream');
      },
    ],
  ])('leaves it to the worker while one is made, as soon as it is %s', (_how, make) => {
    const { terminate, end, stop, unbroken } = sides();
    expect(() =>
      unbroken(() => {
        stop();
        stop();
        expect(end).not.toHaveBeenCalled();
        return make();
      }),
    ).toThrow('ended itself');
    expect(end).toHaveBeenCalledTimes(1);
    expect(terminate).not.toHaveBeenCalled();
  });

  it('lets no stream begin after it', () => {
    const { stop, unbroken } = sides();
    stop();
    const make = vi.fn();
    expect(() => {
      unbroken(make);
    }).toThrow('ended itself');
    expect(make).not.toHaveBeenCalled();
  });
});

it('makes no stream when there is no room for it, and can be ended all the same', () => {
  const { terminate, checkRoom, stop, unbroken } = sides();
  checkRoom.mockImplementationOnce(() => {
    throw new Error('no room');
  });
  const make = vi.fn();
  expect(() => {
    unbroken(make);
  }).toThrow('no room');
  expect(make).not.toHaveBeenCalled();
  stop();
  expect(terminate).toHaveBeenCalledTimes(1);
});

describe('B18 with Node’s own streams', () => {
  it('60 workers, each ended while it does nothing but make them, and the process goes on', async () => {
    // A process of its own: without the switch it aborts, after 9 workers on average. With a switch
    // that ends nobody it would go on for ever, so it is killed before the test's time is up, and
    // kills itself should Vitest be gone by then.
    const module = JSON.stringify(new URL('./worker-end.ts', import.meta.url));
    const worker = `
      import { parentPort, workerData } from 'node:worker_threads';
      import { createGunzip } from 'node:zlib';
      import { createUnbroken } from ${module};
      const unbroken = createUnbroken(workerData, { end: () => process.exit(), checkRoom() {} });
      parentPort.postMessage('here');
      for (;;) unbroken(() => createGunzip());`;
    const companion = `
      import { once } from 'node:events';
      import { setTimeout as pause } from 'node:timers/promises';
      import { Worker } from 'node:worker_threads';
      import { createEndSwitch, endWorker } from ${module};
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50_000).unref();
      const program = new URL(${JSON.stringify(`data:text/javascript,${encodeURIComponent(worker)}`)});
      let ended = 0;
      const startAndEnd = async (after) => {
        const workerData = createEndSwitch();
        const worker = new Worker(program, { workerData });
        await once(worker, 'message');
        await pause(after);
        const exit = once(worker, 'exit');
        endWorker(worker, workerData);
        await exit;
        ended += 1;
      };
      for (let round = 0; round < 15; round += 1) await Promise.all([0, 1, 2, 3].map(startAndEnd));
      console.log(ended);`;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '--eval', companion],
      { timeout: 45_000, killSignal: 'SIGKILL' },
    );
    expect(stdout.trim()).toBe('60');
  }, 60_000);
});
