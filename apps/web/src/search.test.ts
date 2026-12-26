// Search in the composition root (US-37; ./search.ts, its lazy ./search-parts.ts): nothing loads before
// Search opens; the search is made once; what it shares with the screens across the accounts; a chunk
// that didn't load is asked for again; the stop. Placeholders only (AGENTS.md rule 2).
import type { SearchService } from '@salon/core/app';
import { writable, type Clock, type Logger } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import {
  createSearchParts,
  type SearchAcross,
  type SearchParts,
  type SearchPartsDeps,
} from './search-parts.ts';
import { createSearchSlot, type LoadSearchParts, type SearchSlotDeps } from './search.ts';

const clock: Clock = { now: () => 0, monotonic: () => 0, after: () => () => undefined };
const quiet = () => undefined;
const log: Logger = { debug: quiet, info: quiet, warn: quiet, error: quiet };

const across = {
  languages: { of: () => null, onChanged: () => quiet },
  turns: { run: vi.fn() },
} as unknown as SearchAcross;

/** The root's parts, with one account saved. */
function deps(): SearchPartsDeps {
  return {
    accounts: writable([]),
    account: () => undefined,
    view: { together: writable(false), takingPart: writable([]) },
    live: { enabled: writable(false) },
    catalogues: { of: vi.fn(), onRevalidated: () => quiet },
    pool: { hold: vi.fn() },
    data: { catalogue: vi.fn() },
    keep: vi.fn(),
    secrets: { get: vi.fn() },
    playback: writable({ s: 'idle' }),
    languages: {
      state: writable({ version: 0 }),
      onChanged: () => quiet,
    },
    library: { onStored: () => quiet },
    companion: {
      http: { send: vi.fn() },
      baseUrl: '/api/v1',
      capabilities: writable(null),
      start: vi.fn(() => Promise.resolve()),
    },
    clock,
    log,
  } as unknown as SearchPartsDeps;
}

describe('the slot in the first download', () => {
  function slot(options: { readonly fails?: boolean } = {}) {
    const search = {} as SearchService;
    const service = vi.fn<(across: SearchAcross | null) => SearchService>(() => search);
    const dispose = vi.fn<() => void>();
    const home = {} as SearchParts['home'];
    const parts: SearchParts = { service, home, dispose };
    const create = vi.fn(() => parts);
    const load = vi.fn<LoadSearchParts>(() => Promise.resolve({ createSearchParts: create }));
    if (options.fails === true) {
      load.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    }
    let shared: SearchAcross | null = null;
    const given: SearchSlotDeps = { ...deps(), across: () => Promise.resolve(shared) };
    return {
      slot: createSearchSlot(given, load),
      ...{ search, home, service, dispose, create, load },
      save: () => void (shared = across),
    };
  }

  it('loads nothing before Search opens, and makes the parts once', async () => {
    const s = slot();
    expect(s.load).not.toHaveBeenCalled();
    expect(await s.slot.service()).toBe(s.search);
    s.save();
    await s.slot.service();
    expect(s.create).toHaveBeenCalledOnce();
    // A second account saved in between: with what the accounts have together.
    expect(s.service.mock.calls).toEqual([[null], [across]]);
    s.slot.dispose();
    expect(s.dispose).toHaveBeenCalledOnce();
  });

  it('Salon’s own films and series have the accounts’ indexes of the same parts (US-72)', async () => {
    const s = slot();
    expect(await s.slot.home()).toBe(s.home);
    await s.slot.service();
    expect(s.create).toHaveBeenCalledOnce();
    s.slot.dispose();
    await expect(s.slot.home()).rejects.toThrow('stopped');
  });

  it('a chunk that did not load rejects, and the next opening tries again', async () => {
    const s = slot({ fails: true });
    await expect(s.slot.service()).rejects.toThrow('offline');
    expect(await s.slot.service()).toBe(s.search);
  });

  it('stopped while it loads: nothing is made', async () => {
    const s = slot();
    const asked = s.slot.service();
    s.slot.dispose();
    await expect(asked).rejects.toThrow('stopped');
    expect(s.create).not.toHaveBeenCalled();
  });
});

describe('the parts', () => {
  it('keep one search while what it shares is the same, and make another once a second account is saved', () => {
    const parts = createSearchParts(deps());
    const alone = parts.service(null);
    expect(parts.service(null)).toBe(alone);
    const together = parts.service(across);
    expect(together).not.toBe(alone);
    expect(parts.service(across)).toBe(together);
    parts.dispose();
  });

  it('ask the home server again when Search opens and it is away', () => {
    const given = deps();
    const parts = createSearchParts(given);
    expect(given.companion.start).not.toHaveBeenCalled();
    parts.service(null).open();
    expect(given.companion.start).toHaveBeenCalledOnce();
    parts.dispose();
  });
});
