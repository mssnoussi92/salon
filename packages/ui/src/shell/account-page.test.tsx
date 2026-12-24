// A page's context when its route names a saved account (US-69; ADR-0020 §12): the catalogue, the
// library and the content-language choices of that account's server, the account in use's own when
// both are on one server, and what stays when the lists the accounts have together didn't load.
// Placeholders only.
import {
  accountIdFromBytes,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type LibraryKey,
} from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { accountScreen, servicesOf } from './account-page.tsx';
import type { AccountPages, AppContext, PageAccount, TogetherLists } from './types.ts';

const idOf = (n: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(n));
const keyOf = (host: string): LibraryKey =>
  libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 }));

const MAIN: PageAccount = { id: idOf(1), libraryKey: keyOf('provider.example') };
const OTHER: PageAccount = { id: idOf(2), libraryKey: keyOf('other.example') };
const NEIGHBOUR: PageAccount = { id: idOf(3), libraryKey: MAIN.libraryKey };

/** The app's context, with MAIN in use. */
function appContext(loaded = true): AppContext {
  const saved = [MAIN, OTHER, NEIGHBOUR];
  const accounts = {
    list: writable(
      saved.map(({ id }, i) => ({ id, nickname: `Example ${String(i)}`, isActive: i === 0 })),
    ),
    together: writable(true),
    find: (id: string) => saved.find((each) => each.id === id) ?? null,
    catalogue: (id: AccountId) => `catalogue of ${id}`,
    replace: (id: AccountId) => `/accounts/${id}/replace`,
    status: (id: AccountId) => `/accounts/${id}`,
  } as unknown as AccountPages;
  const lists = {
    library: { of: (key: LibraryKey) => `library of ${key}` },
    languages: { of: (key: LibraryKey) => ({ state: `choices of ${key}` }) },
  } as unknown as TogetherLists;
  return {
    accounts,
    services: {
      library: 'own library',
      languages: { state: 'own choices' },
      catalogue: 'own catalogue',
      across: { loaded: () => (loaded ? lists : null) },
    },
  } as unknown as AppContext;
}

/** The context the page of `acc` gets. */
function contextFor(acc: AccountId | undefined, loaded = true) {
  const ctx = appContext(loaded);
  let page: AppContext | undefined;
  const screen = accountScreen({
    inUse: writable<PageAccount | null>(MAIN),
    createModel(given) {
      page = given;
      return { dispose: () => undefined };
    },
    View: () => null,
  });
  screen.createModel(ctx, acc === undefined ? {} : { acc });
  if (page === undefined) throw new Error('no page');
  const { library, languages, catalogue } = page.services;
  return { library, languages, choices: languages?.state, catalogue };
}

describe('the services of a page', () => {
  it('of another server’s account: its catalogue, library and content-language choices', () => {
    const { languages, ...services } = contextFor(OTHER.id);
    expect(services).toEqual({
      library: `library of ${OTHER.libraryKey}`,
      choices: `choices of ${OTHER.libraryKey}`,
      catalogue: `catalogue of ${OTHER.id}`,
    });
    // The lists end them, not the page.
    expect(() => languages?.dispose()).not.toThrow();
  });

  it('of another account on the same server: the app’s own library and choices', () => {
    expect(contextFor(NEIGHBOUR.id)).toMatchObject({
      library: 'own library',
      choices: 'own choices',
      catalogue: `catalogue of ${NEIGHBOUR.id}`,
    });
  });

  it('of the account in use: as the app has them', () => {
    for (const acc of [undefined, MAIN.id]) {
      expect(contextFor(acc)).toMatchObject({
        library: 'own library',
        choices: 'own choices',
        catalogue: 'own catalogue',
      });
    }
  });

  it('when the lists didn’t load: no library rather than the wrong one, and the choices in use', () => {
    const { library, choices } = contextFor(OTHER.id, false);
    expect(library).toBeUndefined();
    expect(choices).toBe('own choices');
  });
});

describe('the services of an item of another account, on a page of MAIN (CORE-20)', () => {
  const servicesAt = servicesOf(appContext(), MAIN.id);
  it('its own account’s catalogue and library; the page’s for the page’s account', () => {
    expect(servicesAt(OTHER.id)).toMatchObject({
      library: `library of ${OTHER.libraryKey}`,
      catalogue: `catalogue of ${OTHER.id}`,
    });
    expect(servicesAt(NEIGHBOUR.id)).toMatchObject({
      library: 'own library',
      catalogue: `catalogue of ${NEIGHBOUR.id}`,
    });
    expect(servicesAt(MAIN.id)).toMatchObject({
      library: 'own library',
      catalogue: 'own catalogue',
    });
  });

  it('an account that is no longer saved: never the page’s', () => {
    const gone = idOf(9);
    expect(servicesAt(gone)).toEqual({ catalogue: `catalogue of ${gone}` });
  });
});
