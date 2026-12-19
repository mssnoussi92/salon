// The browser tests' global setup (vitest-global-setup.ts): one live mock per suite, handed over
// with `provide`, all closed by the teardown it returns.
import { describe, expect, it } from 'vitest';
import setup, { MOCK_SUITES, type ProvidingProject } from './vitest-global-setup.ts';

/** Does a mock answer its control API at `url`? */
async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/__mock/state`)).ok;
  } catch {
    return false;
  }
}

describe('the mock providers global setup', () => {
  it('starts one mock per suite, each on its own port, and closes them all', async () => {
    const provided: Record<string, unknown> = {};
    const project: ProvidingProject = {
      provide: (key, value) => {
        provided[key] = value;
      },
    };
    const teardown = await setup(project);
    const urls = provided['mockProviders'] as Record<string, string>;
    expect(Object.keys(urls)).toEqual([...MOCK_SUITES]);
    const all = Object.values(urls);
    expect(new Set(all).size).toBe(all.length);
    for (const url of all) {
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(await answers(url)).toBe(true);
    }
    await teardown();
    for (const url of all) expect(await answers(url)).toBe(false);
  });
});
