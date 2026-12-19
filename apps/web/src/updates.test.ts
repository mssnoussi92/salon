// The UpdateService's web side (CORE-13): `/version.json` from the page's own server, the page's
// build, and a start that failed, which loads another deployed build once per tab. happy-dom;
// made-up build IDs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RELOADED_FOR_KEY, fetchVersionJson, recoverStart, runningBuild } from './updates.ts';

const RUNNING = '20261212-0900-abc1234';
const NEWER = '20261212-1430-def5678';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('/version.json', () => {
  it('is read from the page’s own server, past the HTTP cache', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ buildId: NEWER }))));
    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    await expect(fetchVersionJson(signal)).resolves.toEqual({ buildId: NEWER });
    expect(fetch).toHaveBeenCalledWith('/version.json', { cache: 'no-store', signal });
  });

  it('an error answer rejects', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    await expect(fetchVersionJson(new AbortController().signal)).rejects.toThrow('HTTP 404');
  });

  it('a dev server or a test has no build of its own (base /)', () => {
    expect(runningBuild()).toBeNull();
  });
});

describe('a start that failed', () => {
  const recovery = (deployed: unknown, running: string | null = RUNNING) => {
    const reload = vi.fn();
    const fetchVersion = vi.fn(() =>
      deployed instanceof Error ? Promise.reject(deployed) : Promise.resolve(deployed),
    );
    return {
      reload,
      fetchVersion,
      run: () => recoverStart({ running, fetchVersion, session: () => sessionStorage, reload }),
    };
  };

  it('another build deployed: the page loads it, once per build in this tab', async () => {
    const r = recovery({ buildId: NEWER });
    await expect(r.run()).resolves.toBe(true);
    expect(r.reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOADED_FOR_KEY)).toBe(NEWER);
    // The new build failed to start too: no loop.
    await expect(r.run()).resolves.toBe(false);
    expect(r.reload).toHaveBeenCalledTimes(1);
  });

  it('the same build, no valid build, no answer or a dev server: nothing', async () => {
    for (const r of [
      recovery({ buildId: RUNNING }),
      recovery({ buildId: 'bootstrap' }),
      recovery(new Error('offline')),
      recovery({ buildId: NEWER }, null),
    ]) {
      await expect(r.run()).resolves.toBe(false);
      expect(r.reload).not.toHaveBeenCalled();
    }
  });

  it('no session storage to remember it in: no reload rather than a loop', async () => {
    const reload = vi.fn();
    const result = await recoverStart({
      running: RUNNING,
      fetchVersion: () => Promise.resolve({ buildId: NEWER }),
      session: () => {
        throw new Error('SecurityError');
      },
      reload,
    });
    expect(result).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
