// Settings → Content languages with several servers (US-68), the model without a screen: where it
// starts, what a server chosen replaces, and what still answers for the one left. Over CORE-19d's
// own LibraryLanguages and a library in memory. Placeholders only.
import { createContentLanguageService } from '@salon/core/app';
import type { LibraryKey } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import {
  SAID_MS,
  createLanguagesModel,
  type LanguagesModel,
  type LanguagesVariant,
} from './languages-model.ts';
import type { LoadLanguageServers } from './servers.ts';
import {
  LIBRARY,
  LISTS,
  SECOND,
  SECOND_LISTS,
  THIRD,
  fakeCatalogue,
  listsCatalogue,
  memoryLibrary,
  savedAccounts,
  type SavedStandIn,
} from './test-support.tsx';

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
const ALL_ON = { fr: true, ar: true, en: true, sub: true };
const ONLY_ENGLISH = { fr: false, ar: false, en: true, sub: false };

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

const monday: SavedStandIn = {
  nickname: 'Trial Monday',
  libraryKey: LIBRARY,
  catalogue: listsCatalogue(),
};
const backup: SavedStandIn = { ...monday, nickname: 'Backup', libraryKey: SECOND };

interface Options {
  readonly saved?: readonly SavedStandIn[];
  /** The account in use; null: none. */
  readonly inUse?: string | null;
  readonly variant?: LanguagesVariant;
  readonly load?: (servers: LoadLanguageServers) => LoadLanguageServers;
}

/** Trial Monday in use on LIBRARY, and Backup on SECOND, which keeps English alone. */
async function setup(options: Options = {}) {
  const second = listsCatalogue(SECOND_LISTS);
  const saved = options.saved ?? [monday, { ...backup, catalogue: second }];
  const inUse = options.inUse === undefined ? 'Trial Monday' : options.inUse;
  const clock = manualClock();
  const library = memoryLibrary({
    libraryKey: SECOND,
    sort: {},
    showAdult: false,
    contentLanguages: ONLY_ENGLISH,
    updatedAt: 1,
  });
  const own = saved.find(({ nickname }) => nickname === inUse)?.libraryKey ?? null;
  const active = writable<{ readonly libraryKey: LibraryKey } | null>(
    own === null ? null : { libraryKey: own },
  );
  const catalogue = listsCatalogue();
  const service = createContentLanguageService({ active, library, catalogue, clock, log: LOG });
  await service.ready();
  const accounts = savedAccounts(saved, { languages: service, library, clock }, inUse);
  const toast = vi.fn();
  const ctx = {
    clock,
    services: { catalogue, languages: service },
    navigation: {},
    overlays: { showToast: toast },
    accounts: accounts.pages,
    i18n: { translator: { get: () => ({ t: (key: string) => key }) } },
  } as unknown as AppContext;
  const load = options.load?.(accounts.load) ?? accounts.load;
  const model = createLanguagesModel(ctx, options.variant ?? 'settings', load);
  stops.push(() => model.dispose());
  await flush();
  return { model, service, library, clock, catalogue, second, accounts, active, toast };
}

const names = (model: LanguagesModel): (readonly string[])[] | undefined =>
  model.servers.get()?.servers.map((server) => server.names);
const shown = (model: LanguagesModel): readonly string[] | undefined =>
  model.servers.get()?.shown.names;
const counts = (model: LanguagesModel): string => {
  const { live, movie, series } = model.sections.get();
  return [live, movie, series]
    .map((view) =>
      view.s === 'ready' ? `${String(view.review.shown)}/${String(view.review.total)}` : view.s,
    )
    .join(' ');
};

describe('the servers (US-68 AC1, AC3)', () => {
  it('one entry per server, its accounts in the saved order; it starts on the account in use’s', async () => {
    const { model, catalogue } = await setup({
      saved: [backup, monday, { ...backup, nickname: 'Spare' }],
    });
    expect(names(model)).toEqual([['Backup', 'Spare'], ['Trial Monday']]);
    expect(shown(model)).toEqual(['Trial Monday']);
    // The app's own service and catalogue, asked once: nothing is read again for the chooser.
    expect(catalogue.categories).toHaveBeenCalledTimes(3);
    expect(model.source.get()).toEqual({ turn: 0, account: null });
  });

  it('two accounts of one server, or no list of servers: no chooser', async () => {
    const one = await setup({ saved: [monday, { ...monday, nickname: 'Backup' }] });
    expect(one.model.servers.get()).toBeNull();
    const none = await setup({ load: () => () => Promise.resolve(null) });
    expect(none.model.servers.get()).toBeNull();
    none.model.chooseServer(none.accounts.id('Backup'));
    await flush();
    expect(counts(none.model)).toBe('3/4 3/3 1/2');
  });

  it('the first-run step has none: it is about the new server', async () => {
    const load = vi.fn<LoadLanguageServers>();
    const { model } = await setup({ variant: 'first-run', load: () => load });
    expect(load).not.toHaveBeenCalled();
    expect(model.servers.get()).toBeNull();
  });

  it('a rename shows at once', async () => {
    const { model, accounts } = await setup();
    accounts.views.update((views) =>
      views.map((view) =>
        view.nickname === 'Backup' ? { ...view, nickname: 'Living room' } : view,
      ),
    );
    expect(names(model)).toEqual([['Trial Monday'], ['Living room']]);
  });

  it('no account in use: the first server, from its own account', async () => {
    const { model, accounts } = await setup({ saved: [backup, monday], inUse: null });
    expect(shown(model)).toEqual(['Backup']);
    expect(model.switches.get()).toEqual(ONLY_ENGLISH);
    expect(model.source.get().account).toBe(accounts.id('Backup'));
  });
});

describe('another server chosen (US-68 AC2)', () => {
  it('its switches, lists and counts replace the ones shown; the status line names it for 4 s', async () => {
    const { model, accounts, clock, second } = await setup();
    expect(counts(model)).toBe('3/4 3/3 1/2');
    const seen: unknown[] = [];
    model.switches.subscribe((now) => seen.push(now));
    model.chooseServer(accounts.id('Backup'));
    await flush();
    expect(shown(model)).toEqual(['Backup']);
    // Once its choices are read: never the defaults first.
    expect(seen).toEqual([ONLY_ENGLISH]);
    expect(counts(model)).toBe('2/3 1/1 0/0');
    expect(model.source.get()).toEqual({ turn: 1, account: accounts.id('Backup') });
    expect(model.status.get()).toEqual({ s: 'server', names: ['Backup'] });
    clock.advance(SAID_MS);
    expect(model.status.get()).toEqual({ s: 'switches', on: ['en'] });
    // Three category lists, never an item list (AGENTS.md rule 5).
    expect(second.categories.mock.calls.map(([kind]) => kind)).toEqual(['live', 'movie', 'series']);
    expect(second.items).not.toHaveBeenCalled();
  });

  it('a switch, a tick and Reset act on it alone', async () => {
    const { model, accounts, library, service } = await setup();
    await service.setShown('live', LISTS.live[0]!, false);
    expect(model.changed.get()).toBe(1);
    model.chooseServer(accounts.id('Backup'));
    await flush();
    expect(model.changed.get()).toBe(0);
    model.toggle('fr');
    const weather = model.sections.get().live;
    if (weather.s !== 'ready') throw new Error('no list');
    model.tick('live', weather.review.rows[0]!);
    await flush();
    expect(library.source(SECOND)?.contentLanguages).toEqual({ ...ONLY_ENGLISH, fr: true });
    expect(library.overrides(SECOND)).toEqual(new Map([['live:101', 'hide']]));
    expect(model.changed.get()).toBe(1);
    model.reset();
    await flush();
    expect(model.status.get()).toEqual({ s: 'reset', count: 1 });
    expect(library.overrides(SECOND).size).toBe(0);
    // The other server's own hand choice, of a category with the same ID, stays.
    expect(library.overrides()).toEqual(new Map([['live:101', 'hide']]));
    expect(service.selection.get()).toBeNull();
    model.chooseServer(accounts.id('Trial Monday'));
    await flush();
    expect(model.switches.get()).toEqual(ALL_ON);
    expect(model.changed.get()).toBe(1);
    expect(model.source.get()).toEqual({ turn: 2, account: null });
  });

  it('the server shown, or one that is gone: nothing is read again', async () => {
    const { model, accounts, catalogue } = await setup();
    model.chooseServer(accounts.id('Trial Monday'));
    model.chooseServer('gone');
    await flush();
    expect(catalogue.categories).toHaveBeenCalledTimes(3);
    expect(model.status.get().s).toBe('switches');
  });

  it('two choices in a row: the last one shows, the first is never asked for its lists', async () => {
    const third = listsCatalogue(SECOND_LISTS);
    const second = listsCatalogue(SECOND_LISTS);
    const { model, accounts } = await setup({
      saved: [
        monday,
        { ...backup, catalogue: second },
        { nickname: 'Spare', libraryKey: THIRD, catalogue: third },
      ],
    });
    model.chooseServer(accounts.id('Backup'));
    model.chooseServer(accounts.id('Spare'));
    await flush();
    expect(shown(model)).toEqual(['Spare']);
    expect(second.categories).not.toHaveBeenCalled();
    // Back to the one shown before the next one's choices are read: it stays.
    model.chooseServer(accounts.id('Backup'));
    model.chooseServer(accounts.id('Spare'));
    await flush();
    expect(shown(model)).toEqual(['Spare']);
    expect(model.source.get().turn).toBe(1);
  });

  it('the requests of the server left stop, and what it still answers changes nothing', async () => {
    const slow = fakeCatalogue();
    const { model, accounts, clock } = await setup({
      saved: [monday, { ...backup, catalogue: slow }],
    });
    model.chooseServer(accounts.id('Backup'));
    await flush();
    expect(counts(model)).toBe('loading loading loading');
    const signals = slow.categories.mock.calls.map(([, o]) => o?.signal);
    model.chooseServer(accounts.id('Trial Monday'));
    await flush();
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, true]);
    slow.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    clock.advance(60_000);
    expect(slow.categories).toHaveBeenCalledTimes(3);
    expect(counts(model)).toBe('3/4 3/3 1/2');
  });

  it('a write on the server left that fails says so, and leaves the switches shown alone', async () => {
    const { model, accounts, library, service, toast } = await setup();
    library.failWrites(true);
    model.toggle('fr');
    model.chooseServer(accounts.id('Backup'));
    await flush();
    expect(toast).toHaveBeenCalledExactlyOnceWith({ text: 'languages.unsaved' });
    expect(model.switches.get()).toEqual(ONLY_ENGLISH);
    expect(service.selection.get()).toBeNull();
  });

  it('left while the choices are read: nothing more is asked', async () => {
    const { model, accounts, second, clock } = await setup();
    model.chooseServer(accounts.id('Backup'));
    model.dispose();
    await flush();
    expect(second.categories).not.toHaveBeenCalled();
    expect(clock.pending()).toBe(0);
  });
});

describe('the accounts change while the page shows', () => {
  it('the server shown goes: the account in use’s comes back, with nothing said', async () => {
    const { model, accounts } = await setup({
      saved: [
        monday,
        backup,
        { nickname: 'Spare', libraryKey: THIRD, catalogue: listsCatalogue() },
      ],
    });
    model.chooseServer(accounts.id('Spare'));
    await flush();
    accounts.views.update((views) => views.slice(0, 2));
    await flush();
    expect(shown(model)).toEqual(['Trial Monday']);
    expect(model.status.get().s).toBe('switches');
    // One server left: the page is as with one.
    accounts.views.update((views) => views.slice(0, 1));
    expect(model.servers.get()).toBeNull();
  });

  it('the account in use moves to the server shown: it stays, through the app’s own service', async () => {
    const { model, accounts, active, library, second } = await setup();
    model.chooseServer(accounts.id('Backup'));
    await flush();
    // Backup is in use from now: the app's own service holds its choices.
    active.set({ libraryKey: SECOND });
    accounts.views.update((views) =>
      views.map((view) => ({ ...view, isActive: view.nickname === 'Backup' })),
    );
    await flush();
    expect(shown(model)).toEqual(['Backup']);
    expect(model.source.get().account).toBeNull();
    expect(second.categories).toHaveBeenCalledTimes(3);
    model.toggle('ar');
    await flush();
    expect(library.source(SECOND)?.contentLanguages).toEqual({ ...ONLY_ENGLISH, ar: true });
  });
});
