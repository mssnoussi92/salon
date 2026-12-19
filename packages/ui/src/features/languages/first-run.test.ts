// Where the first save of an account goes (US-63 AC1, US-63a): the language step while the host
// has no choice, Home once it has one. Placeholders only.
import { createContentLanguageService } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { manualClock } from '../player/test-support.tsx';
import { LANGUAGES_PATH, pathAfterAccountSaved } from './first-run.ts';
import { LIBRARY, listsCatalogue, memoryLibrary, type MemoryLibrary } from './test-support.tsx';

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const serviceOver = (library: MemoryLibrary) =>
  createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library,
    catalogue: listsCatalogue(),
    clock: manualClock(),
    log: LOG,
  });

describe('pathAfterAccountSaved', () => {
  it('the language step while this host has no choice', async () => {
    expect(await pathAfterAccountSaved(serviceOver(memoryLibrary()))).toBe(LANGUAGES_PATH);
  });

  it('Home once it has one: a second account, or one replaced on the same host', async () => {
    const library = memoryLibrary({
      libraryKey: LIBRARY,
      contentLanguages: { fr: true, ar: false, en: false, sub: false },
      sort: {},
      showAdult: false,
      updatedAt: 1,
    });
    expect(await pathAfterAccountSaved(serviceOver(library))).toBe('/home');
  });

  it('Home without the service (a root that has none)', async () => {
    expect(await pathAfterAccountSaved(undefined)).toBe('/home');
  });
});
