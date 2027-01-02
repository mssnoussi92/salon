// Salon's own categories on Live TV, of the phone, the Fold and the laptop, and of the TV (US-72; ADR-0024; OD-30;
// 05 §4.6), through the real shell, engine and virtualiser: the rail by default, a country under its
// entry, the providers' list one step away and back, accounts that answer late or never, a list whose
// rows go and come back, and Back from the player. Placeholders only: every name is made up.
import { fail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import { RAIL_STEP_MS } from '../../shell/tv/rail.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import frame from './frame.module.css';
import {
  BACKUP,
  group,
  MONDAY,
  note,
  row,
  source,
  SPARE,
  type FakeAccounts,
} from './grouped.test-support.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { liveEn } from './messages.en.ts';
import { liveFr } from './messages.fr.ts';
import { SLOW_MS } from './live-view.ts';
import { PARTIAL_WAIT_MS } from './parts.ts';
import {
  channelsOf,
  entry,
  fakeSalon,
  railOf,
  salonAccounts,
  type FakeSalon,
} from './salon.test-support.ts';
import {
  cached,
  categories,
  channels,
  settle,
  startLive,
  stopLive,
  sync,
  type Live,
  type LiveOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

/** From one row of the rail to the next on touch: 48 and 8. */
const ROW_PITCH = 56;
const FOLD = { width: 884, height: 1104 };
const GENERAL = entry('live/ar/general', 1, [MONDAY, BACKUP], ['eg', 'ma']);
const SPORT = entry('live/ar/sport', 2);
const FRENCH = entry('live/fr/news', 3);
const ENTRIES = [GENERAL, SPORT, FRENCH];
const ROWS = Array.from({ length: 6 }, (_, i) => row(source(i + 1, MONDAY)));

/** Every entry answered: six channels in each, two under Egypt. */
function answered(): FakeSalon {
  const salon = fakeSalon(railOf(ENTRIES));
  for (const { category } of ENTRIES) salon.setChannels(category.id, channelsOf(ROWS));
  salon.setChannels('live/ar/general/eg', channelsOf(ROWS.slice(0, 2)));
  return salon;
}

const start = (
  salon: FakeSalon,
  options: LiveOptions = {},
  accounts: FakeAccounts = salonAccounts(salon),
): Promise<Live> => startLive({ ...options, accounts });

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '');
const railRows = (l: Live): Element[] => [
  ...l.host.querySelectorAll('main nav [data-focus-index]'),
];
/** Each row as a screen reader says it, without its number. */
const railNames = (l: Live): string[] =>
  railRows(l).map((each) =>
    plain(each.getAttribute('aria-label') ?? each.textContent).replace(/ · \d+ channels?$/, ''),
  );
/** Each row as it is seen: what stands over the name, the name, the number. */
const railWords = (l: Live): string[] =>
  railRows(l).map((each) =>
    [...each.querySelectorAll('span')]
      .filter((span) => span.querySelector('span') === null)
      .map((span) => plain(span.textContent))
      .filter((words) => words !== '')
      .join(' | '),
  );
const main = (l: Live): string => plain(l.host.querySelector('main')?.textContent);
const click = async (target: HTMLElement): Promise<void> => {
  sync(() => target.click());
  await settle();
};

describe('the rail', () => {
  it('Salon’s own, by default: the first entry open, its countries under it, the providers’ last', async () => {
    const l = await start(answered());
    expect(railNames(l)).toEqual([
      'Arabic · General',
      'Arabic · General · Egypt',
      'Arabic · General · Morocco',
      'Arabic · Sport',
      'French · News',
      liveEn['live.salon.to.provider'],
    ]);
    expect(l.heading()).toBe('Arabic · General · 6 channels');
    expect(l.focused()).toContain('channels-');
  });

  it('a country asks for its own lists alone, and closes with its entry (OD-30, AC10)', async () => {
    const salon = answered();
    const l = await start(salon, { uiMode: 'touch', viewport: FOLD });
    await click(l.row('Egypt'));
    expect(l.heading()).toBe('Arabic · General · Egypt · 2 channels');
    expect(salon.opened).toEqual(['live/ar/general', 'live/ar/general/eg']);
    expect(salon.held()).toBe('live/ar/general');
    await click(l.row('Arabic · Sport'));
    expect(railNames(l)).toEqual([
      'Arabic · General',
      'Arabic · Sport',
      'French · News',
      liveEn['live.salon.to.provider'],
    ]);
    expect(salon.held()).toBe('live/ar/sport');
  });

  it('the phone: the entries are the chips, in French', async () => {
    const l = await start(answered(), { uiMode: 'touch', locale: 'fr-FR' });
    expect(l.button('Arabe · Généralistes').getAttribute('aria-current')).toBe('true');
    await click(l.button('Égypte'));
    expect(l.heading()).toBe('Arabe · Généralistes · Égypte · 2 chaînes');
    expect(l.button(liveFr['live.salon.to.provider.short'])).toBeDefined();
  });
});

describe('what a row says (PR 7)', () => {
  it('the language over its first entry alone, and a number once an entry was read whole', async () => {
    const salon = answered();
    salon.setChannels('live/ar/sport', channelsOf(ROWS, { read: 1, lists: 3, rest: 'coming' }));
    const l = await start(salon);
    const last = liveEn['live.salon.to.provider.short'];
    expect(railWords(l)).toEqual([
      'Arabic | General | 6',
      'Egypt',
      'Morocco',
      'Sport',
      'French | News',
      last,
    ]);
    await click(l.row('Arabic · Sport'));
    // Part of it is here: no number yet, and none that grows.
    expect(railWords(l)[1]).toBe('Sport');
    salon.setChannels('live/ar/sport', channelsOf(ROWS));
    await settle();
    expect(railWords(l)).toEqual(['Arabic | General | 6', 'Sport | 6', 'French | News', last]);
    expect(salon.opened).toEqual(['live/ar/general', 'live/ar/sport']);
    expect(railRows(l)[1]?.getAttribute('aria-label')).toBe('Arabic · Sport · 6 channels');
  });

  it('an entry with other lists loses its number', async () => {
    const salon = answered();
    const l = await start(salon);
    await click(l.row('Arabic · Sport'));
    salon.setRail(railOf([entry('live/ar/general', 1, [MONDAY]), SPORT, FRENCH]));
    await settle();
    expect(railWords(l)[0]).toBe('Arabic | General');
  });

  it('“Others” has its lists under it, by their providers’ names', async () => {
    const other = entry('live/ar/other', 4);
    const lists = ['Dune', 'Palm'].map((name, i) => ({
      by: { by: 'list', key: `ar|${name}` } as const,
      lists: { ...group(name, i + 5, [MONDAY]), key: `ar|${name}` },
    }));
    const salon = fakeSalon(railOf([{ ...other, narrowBy: lists }, FRENCH]));
    salon.setChannels('live/ar/other', channelsOf(ROWS));
    salon.setChannels('ar|Palm', channelsOf(ROWS.slice(0, 2)));
    const l = await start(salon);
    expect(railWords(l).slice(0, 4)).toEqual([
      'Arabic | Others | 6',
      'Dune',
      'Palm',
      'French | News',
    ]);
    await click(l.row('Palm'));
    expect(l.heading()).toBe('Arabic · Others · Palm · 2 channels');
    expect(salon.opened).toEqual(['live/ar/other', 'ar|Palm']);
    expect(salon.held()).toBe('live/ar/other');
  });
});

describe('many lists under “Others”', () => {
  const OTHER = entry('live/ar/other', 4);
  const many = (): FakeSalon => {
    const lists = Array.from({ length: 22 }, (_, i) => ({
      by: { by: 'list', key: `ar|${String(i)}` } as const,
      lists: { ...group(`Palm ${String(i + 1)}`, i + 5, [MONDAY]), key: `ar|${String(i)}` },
    }));
    const salon = fakeSalon(railOf([{ ...OTHER, narrowBy: lists }, FRENCH]));
    salon.setChannels('live/ar/other', channelsOf(ROWS));
    salon.setChannels('ar|8', channelsOf(ROWS.slice(0, 2)));
    return salon;
  };
  const all = liveEn['live.salon.lists.all']('22');

  it('the TV: OK on “Show all” opens the rest in its place, nothing is asked, the remote is on the first', async () => {
    const salon = many();
    const l = await start(salon, { uiMode: 'tv' });
    const down = async (times: number): Promise<void> => {
      for (let i = 0; i < times; i++) {
        l.press('down');
        l.press('down', 'up');
        await settle();
      }
    };
    l.press('left');
    l.press('left', 'up');
    await settle();
    await down(9);
    expect(railWords(l)[l.index() ?? -1]).toBe(all);
    // The focus alone does nothing.
    l.clock.advance(RAIL_STEP_MS);
    await settle();
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(railWords(l)).not.toContain(all);
    expect([l.focused(), railWords(l)[l.index() ?? -1]]).toEqual(['rail', 'Palm 9']);
    expect(salon.opened).toEqual(['live/ar/other']);
    l.clock.advance(RAIL_STEP_MS);
    await settle();
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(salon.opened).toEqual(['live/ar/other', 'ar|8']);
    expect(railWords(l)).not.toContain(all);
  });

  it('the phone’s sheet stays open for it', async () => {
    const l = await start(many(), { uiMode: 'touch' });
    await click(l.button(liveEn['live.category.all']));
    const sheet = () => document.querySelector('[role="dialog"]');
    const more = [...(sheet()?.querySelectorAll('button') ?? [])].find(
      (each) => each.textContent === all,
    );
    if (more === undefined) throw new Error('no row for the rest');
    await click(more);
    expect(sheet()?.textContent).toContain('Palm 9');
    expect(sheet()?.textContent).not.toContain(all);
  });
});

describe('the language over a row, pressed', () => {
  const head = (l: Live | Document, words: string): HTMLElement => {
    const found = [
      ...('host' in l ? l.host : l).querySelectorAll<HTMLElement>('[data-focus-index] span'),
    ].find((each) => each.childElementCount === 1 && each.textContent === words);
    if (found === undefined) throw new Error(`no ${words}`);
    return found;
  };

  it.each([
    ['the Fold', { uiMode: 'touch', viewport: FOLD }],
    ['the laptop', { uiMode: 'desktop' }],
  ] as const)('%s: the languages in the rail’s place; one opens its entry', async (_, options) => {
    const salon = answered();
    const l = await start(salon, options);
    await click(head(l, 'Arabic'));
    expect(l.focused()).toBe('languages-list');
    expect(salon.opened).toEqual(['live/ar/general']);
    const languages = [
      ...l.host.querySelectorAll<HTMLElement>('[data-focus-id$="languages-list"] button'),
    ];
    expect(languages.map((each) => each.textContent)).toEqual(['Arabic', 'French']);
    if (languages[1] === undefined) throw new Error('one language');
    await click(languages[1]);
    expect(salon.opened).toEqual(['live/ar/general', 'live/fr/news']);
    expect([l.focused(), railNames(l)[l.index() ?? -1]]).toEqual(['rail', 'French · News']);
  });

  it('the phone’s sheet: it goes to the language, and opens nothing', async () => {
    const salon = answered();
    const l = await start(salon, { uiMode: 'touch' });
    await click(l.button(liveEn['live.category.all']));
    await click(head(document, 'Arabic'));
    const french = [
      ...document.querySelectorAll<HTMLElement>('[data-focus-id$="languages-list"] button'),
    ][1];
    if (french === undefined) throw new Error('one language');
    await click(french);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(salon.opened).toEqual(['live/ar/general']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('French · News');
  });
});

describe('the providers’ list', () => {
  async function both(): Promise<{ readonly l: Live; readonly salon: FakeSalon }> {
    const salon = answered();
    const accounts = salonAccounts(salon);
    accounts.lists.rail.mockResolvedValue({
      groups: [group('News', 1, [MONDAY]), group('Films', 2, [BACKUP])],
      notes: [],
    });
    accounts.lists.channels.mockResolvedValue({ rows: ROWS.slice(0, 3), notes: [] });
    return { l: await start(salon, {}, accounts), salon };
  }

  it('one step away and back, each where it was left', async () => {
    const { l } = await both();
    await click(l.row('Arabic · Sport'));
    await click(l.row(liveEn['live.salon.to.provider']));
    expect(railNames(l)).toEqual([liveEn['live.salon.to.salon'], 'News', 'Films']);
    expect(l.heading()).toMatch(/^News · 3 channels/);
    await click(l.row('Films'));
    await click(l.row(liveEn['live.salon.to.salon']));
    expect(l.heading()).toBe('Arabic · Sport · 6 channels');
    await click(l.row(liveEn['live.salon.to.provider']));
    expect(l.heading()).toMatch(/^Films/);
  });

  it('the focus on its row opens nothing, OK does; the keys go on from the new list', async () => {
    const { l } = await both();
    l.press('left');
    for (let i = 0; i < 8; i += 1) l.press('down');
    l.clock.advance(SELECT_DELAY_MS * 2);
    await settle();
    expect(railNames(l)[0]).toBe('Arabic · General');
    l.press('ok');
    l.press('ok', 'up');
    await settle();
    expect(railNames(l)[0]).toBe(liveEn['live.salon.to.salon']);
    // The page is another one: the focus is in its channels, not in the header.
    expect(l.focused()).toBe('channels-en%20news');
    l.press('down');
    expect(l.index()).toBe(1);
  });
});

describe('who has Salon’s own', () => {
  /** The account in use's own lists, beside Salon's. */
  const own: LiveOptions = {
    setup: (catalogue) => {
      catalogue.categories.mockResolvedValue(cached(categories(2)));
      catalogue.items.mockResolvedValue(cached(channels(4)));
    },
  };

  it('one account chosen: Salon’s too, and its provider’s own list one step away', async () => {
    const salon = answered();
    const accounts = salonAccounts(salon);
    accounts.view.set('one');
    accounts.grouped.set(false);
    const l = await start(salon, own, accounts);
    expect(l.heading()).toBe('Arabic · General · 6 channels');
    await click(l.row(liveEn['live.salon.to.provider']));
    expect(railNames(l)).toEqual([liveEn['live.salon.to.salon'], 'Category 1', 'Category 2']);
    expect(l.heading()).toBe('Category 1 · 4 channels');
    await click(l.row(liveEn['live.salon.to.salon']));
    expect(l.heading()).toBe('Arabic · General · 6 channels');
  });

  it('“Live TV from every account” off under All accounts: one account’s, as before', async () => {
    const salon = answered();
    const accounts = salonAccounts(salon);
    accounts.grouped.set(false);
    const l = await start(salon, own, accounts);
    expect(railNames(l)).toEqual(['Category 1', 'Category 2']);
    expect(salon.opened).toEqual([]);
  });

  it('a chunk that didn’t load: the providers’, as before', async () => {
    const accounts = salonAccounts(answered());
    accounts.lists.rail.mockResolvedValue({ groups: [group('News', 1, [MONDAY])], notes: [] });
    accounts.lists.channels.mockResolvedValue({ rows: ROWS, notes: [] });
    const none = { ...accounts, live: { ...accounts.live, salon: () => Promise.resolve(null) } };
    const l = await start(fakeSalon(), {}, none);
    expect(railNames(l)).toEqual(['News']);
  });
});

describe('accounts that answer late, or never', () => {
  it('what has come is shown; what comes later moves neither the open entry nor its rows', async () => {
    const salon = fakeSalon(railOf([SPORT], { settled: false, waiting: [SPARE] }));
    salon.setChannels('live/ar/sport', channelsOf(ROWS, { read: 1, lists: 4, rest: 'coming' }));
    const l = await start(salon, {}, salonAccounts(salon, [MONDAY, BACKUP, SPARE]));
    l.press('down');
    const at = l.index();
    expect(l.heading()).toBe('Arabic · Sport · 6 channels and more');
    expect(main(l)).toContain(liveEn['live.salon.read']('1', '4'));
    expect(main(l)).toContain('Not all here yet: Spare.');
    salon.setRail(railOf(ENTRIES));
    await settle();
    expect(l.heading()).toMatch(/^Arabic · Sport/);
    expect(l.index()).toBe(at);
    expect(salon.opened).toEqual(['live/ar/sport']);
    salon.setChannels('live/ar/sport', channelsOf([...ROWS, row(source(7, BACKUP))]));
    await settle();
    expect(l.heading()).toBe('Arabic · Sport · 7 channels · 2 accounts');
    expect(l.index()).toBe(at);
    expect(main(l)).not.toContain('Not all here');
  });

  it('the Fold’s rail: an entry that comes above leaves the open one where the finger sees it', async () => {
    const salon = fakeSalon(railOf([SPORT, FRENCH], { settled: false, waiting: [SPARE] }));
    salon.setChannels('live/fr/news', channelsOf(ROWS));
    const l = await start(salon, { uiMode: 'touch', viewport: FOLD });
    await click(l.row('French · News'));
    const box = l.host.querySelector(`main nav .${frame.scroller ?? ''}`);
    const from = box?.scrollTop ?? NaN;
    salon.setRail(railOf([entry('live/ar/news', 5), SPORT, FRENCH]));
    await settle();
    expect(railNames(l)).toHaveLength(4);
    expect(box?.scrollTop).toBe(from + ROW_PITCH);
  });

  it('the account in use is waited for a second, then what there is opens', async () => {
    const salon = fakeSalon(railOf([FRENCH], { settled: false, waiting: [MONDAY] }));
    salon.setChannels('live/fr/news', channelsOf(ROWS));
    const l = await start(salon);
    expect(salon.opened).toEqual([]);
    l.clock.advance(PARTIAL_WAIT_MS);
    await settle();
    expect(l.heading()).toBe('French · News · 6 channels');
  });

  it('a household’s twenty accounts, most of them down: one line names two and counts the others', async () => {
    const salon = fakeSalon(railOf(ENTRIES, { notes: [note(SPARE), note(BACKUP), note(MONDAY)] }));
    salon.setChannels('live/ar/general', channelsOf(ROWS));
    const l = await start(salon, {}, salonAccounts(salon, [MONDAY, BACKUP, SPARE]));
    expect(main(l)).toContain('No answer from: Spare, Backup and 1 other.');
  });

  it('“you hide everything” only when all have answered', async () => {
    const salon = fakeSalon(railOf([], { settled: true, waiting: [BACKUP] }));
    const l = await start(salon);
    const words = liveEn['live.hidden'];
    expect(l.host.textContent).not.toContain(words);
    salon.setRail(railOf([], { notes: [note(BACKUP)] }));
    await settle();
    expect(l.host.textContent).not.toContain(words);
    salon.setRail(railOf([]));
    await settle();
    expect(l.host.textContent).toContain(words);
  });

  it('nobody answered: the first account’s failure, and Try again asks', async () => {
    const salon = fakeSalon({
      s: 'failed',
      accountId: BACKUP.id,
      error: fail('PROVIDER_DOWN', 'load-category').error,
    });
    const l = await start(salon);
    expect(plain(l.host.textContent)).toContain('Backup');
    l.press('ok');
    l.press('ok', 'up');
    expect(salon.retryRail).toHaveBeenCalledOnce();
    salon.setRail(railOf(ENTRIES));
    await settle();
    expect(salon.opened).toEqual(['live/ar/general']);
  });
});

describe('a list whose rows leave for a moment', () => {
  it('ready, loading, ready: the focus is on the same channel again', async () => {
    const salon = answered();
    const l = await start(salon);
    for (let i = 0; i < 3; i += 1) l.press('down');
    const [on, at] = [l.focused(), l.index()];
    expect(at).toBe(3);
    salon.setChannels('live/ar/general', { s: 'loading' });
    await settle();
    expect(main(l)).not.toContain('Channel 4');
    salon.setChannels('live/ar/general', channelsOf(ROWS));
    await settle();
    expect([l.focused(), l.index()]).toEqual([on, at]);
  });

  it('gone elsewhere meanwhile, the focus stays where the person took it', async () => {
    const salon = answered();
    const l = await start(salon);
    l.press('down');
    salon.setChannels('live/ar/general', { s: 'loading' });
    await settle();
    // It fell on the rail by itself.
    l.press('down');
    const on = l.focused();
    expect(on).toBe('rail');
    salon.setChannels('live/ar/general', channelsOf(ROWS));
    await settle();
    expect(l.focused()).toBe(on);
  });

  it('an adult entry that may no longer show: another opens, nothing of it is left', async () => {
    const adult = entry('live/all/adult', 9);
    const salon = fakeSalon(railOf([...ENTRIES, adult]));
    for (const { category } of [...ENTRIES, adult]) {
      salon.setChannels(category.id, channelsOf(ROWS));
    }
    const l = await start(salon);
    await click(l.row('Adult'));
    expect(l.heading()).toMatch(/^Adult/);
    salon.setRail(railOf(ENTRIES));
    await settle();
    expect(plain(l.host.textContent)).not.toContain('Adult');
    expect(l.heading()).toBe('French · News · 6 channels');
  });
});

describe('from elsewhere and back', () => {
  it('Back from the player lands on the row in its entry (05 §5.5)', async () => {
    const l = await start(answered());
    await click(l.row('Arabic · Sport'));
    await click(l.row('Channel 3'));
    expect(l.playback.play).toHaveBeenCalledOnce();
    l.press('back');
    await settle();
    expect(l.heading()).toBe('Arabic · Sport · 6 channels');
    expect(l.index()).toBe(2);
  });

  it('a route of a provider’s category opens the entry that has it (ADR-0020 §12.2)', async () => {
    const l = await start(answered(), { open: `/live/c/2002?acc=${BACKUP.id}` });
    expect(l.heading()).toBe('Arabic · Sport · 6 channels');
  });
});

describe('nobody is stuck in a rail without rows', () => {
  const MODES = ['tv', 'desktop', 'touch'] as const;
  const toProvider = liveEn['live.salon.to.provider'];
  const toSalon = liveEn['live.salon.to.salon'];

  it.each(MODES)(
    'the %s: the providers’ list fails, or is empty: Salon’s is one press away',
    async (uiMode) => {
      for (const answer of ['fails', 'is empty']) {
        const salon = answered();
        const accounts = salonAccounts(salon);
        if (answer === 'fails')
          accounts.lists.rail.mockRejectedValue(fail('PROVIDER_DOWN', 'load-categories'));
        else accounts.lists.rail.mockResolvedValue({ groups: [], notes: [] });
        const l = await start(salon, { uiMode, viewport: FOLD }, accounts);
        await click(l.row(toProvider));
        expect(l.focused()).not.toContain('tab');
        await click(l.button(toSalon));
        expect(railNames(l)[0]).toBe('Arabic · General');
        stopLive();
      }
    },
  );

  it.each(MODES)(
    'the %s: silent accounts: after 8 s what happens, Try again and the other list',
    async (uiMode) => {
      const salon = fakeSalon(railOf([], { settled: false, waiting: [MONDAY, BACKUP] }));
      const accounts = salonAccounts(salon);
      accounts.lists.rail.mockResolvedValue({ groups: [group('News', 1, [MONDAY])], notes: [] });
      accounts.lists.channels.mockResolvedValue({ rows: ROWS, notes: [] });
      const l = await start(salon, { uiMode, viewport: FOLD }, accounts);
      expect(main(l)).not.toContain(liveEn['live.late']);
      const wait = async (): Promise<void> => {
        sync(() => l.clock.advance(SLOW_MS));
        await settle();
      };
      await wait();
      expect(main(l)).toContain(liveEn['live.late']);
      await click(l.button(liveEn['live.late.again']));
      expect(main(l)).not.toContain(liveEn['live.late']);
      await wait();
      // Somebody answers after all: the rail takes its place again.
      salon.setRail(railOf([SPORT], { settled: false, waiting: [BACKUP] }));
      sync(() => l.clock.advance(PARTIAL_WAIT_MS));
      salon.setChannels('live/ar/sport', channelsOf(ROWS));
      await settle();
      expect(l.heading()).toBe('Arabic · Sport · 6 channels');
      expect(l.focused()).toContain('channels-');
      stopLive();
      const again = await start(salon, { uiMode, viewport: FOLD }, accounts);
      salon.setRail(railOf([], { settled: false, waiting: [MONDAY, BACKUP] }));
      await settle();
      sync(() => again.clock.advance(SLOW_MS));
      await settle();
      await click(again.button(toProvider));
      expect(railNames(again)).toEqual([toSalon, 'News']);
    },
  );
});

describe('the words of a rail without rows', () => {
  it('silence that becomes a failure: the focus stays on Try again, not on the other list', async () => {
    const salon = fakeSalon(railOf([], { settled: false, waiting: [MONDAY, BACKUP] }));
    const l = await start(salon, { uiMode: 'tv' });
    sync(() => l.clock.advance(SLOW_MS));
    await settle();
    expect(l.focused()).toBe('again');
    const { error } = fail('PROVIDER_DOWN', 'load-categories');
    salon.setRail({ s: 'failed', accountId: MONDAY.id, error });
    await settle();
    expect(l.focused()).toBe('retry');
  });

  it('no account has a channel: said so, in both lists, without Content languages', async () => {
    const salon = fakeSalon(railOf([]));
    salon.setEmpty();
    const accounts = salonAccounts(salon);
    accounts.lists.rail.mockResolvedValue({ groups: [], notes: [] });
    const l = await start(salon, {}, accounts);
    const isSaid = (): void => {
      expect(main(l)).toContain(liveEn['live.none.all']);
      expect(main(l)).not.toContain(liveEn['live.hidden.action']);
    };
    isSaid();
    await click(l.button(liveEn['live.salon.to.provider']));
    expect(l.button(liveEn['live.salon.to.salon'])).toBeDefined();
    isSaid();
  });
});

describe('a rail that somebody is on (05 §4.6)', () => {
  const late = async (): Promise<{
    readonly l: Live;
    readonly salon: FakeSalon;
    readonly nav: Element;
  }> => {
    const salon = fakeSalon(railOf([SPORT, FRENCH], { settled: false, waiting: [BACKUP] }));
    for (const each of ENTRIES) salon.setChannels(each.category.id, channelsOf(ROWS));
    const l = await start(salon, { uiMode: 'desktop' });
    const nav = l.host.querySelector('main nav');
    if (nav === null) throw new Error('no rail');
    return { l, salon, nav };
  };
  const ENGLISH = entry('live/en/news', 4);
  const WAY = liveEn['live.salon.to.provider'];
  const before = ['Arabic · Sport', 'French · News', WAY];
  const after = ['Arabic · Sport', 'French · News', 'English · News', WAY];
  const comes = async (salon: FakeSalon, settled = true): Promise<void> => {
    salon.setRail(railOf([SPORT, FRENCH, ENGLISH], { settled }));
    await settle();
  };

  it('under the mouse the rows wait, and come once it has left', async () => {
    const { l, salon, nav } = await late();
    const mouse = (type: string): void =>
      sync(() => void nav.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' })));
    mouse('pointerenter');
    await comes(salon);
    expect(railNames(l)).toEqual(before);
    mouse('pointerleave');
    expect(railNames(l)).toEqual(after);
  });

  it('under a finger too, and one that opens an entry lets them in', async () => {
    const { l, salon, nav } = await late();
    sync(() => void nav.dispatchEvent(new Event('touchstart', { bubbles: true })));
    await comes(salon);
    expect(railNames(l)).toEqual(before);
    await click(l.row('French · News'));
    expect(railNames(l)).toEqual(after);
  });

  it('with the focus on it, until it goes to the channels, or the rail has settled', async () => {
    const { l, salon } = await late();
    l.press('left');
    await comes(salon, false);
    expect(railNames(l)).toEqual(before);
    l.press('right');
    await settle();
    expect(railNames(l)).toEqual(after);
    stopLive();
    const other = await late();
    other.l.press('left');
    await comes(other.salon, false);
    expect(railNames(other.l)).toEqual(before);
    await comes(other.salon);
    expect(railNames(other.l)).toEqual(after);
  });
});

describe('the TV’s rail', () => {
  const wall = (l: Live): string[] =>
    [...l.host.querySelectorAll("[data-stage='words'] p")].map((p) => plain(p.textContent));
  /** One press on the remote, let go at once; then the rail opens what it is on. */
  const press = async (l: Live, ...keys: readonly ('up' | 'down' | 'left' | 'right' | 'ok')[]) => {
    for (const key of keys) {
      l.press(key);
      l.press(key, 'up');
      await settle();
    }
  };
  const rested = async (l: Live): Promise<void> => {
    l.clock.advance(RAIL_STEP_MS);
    await settle();
  };
  const onTv = async (salon = answered(), options: LiveOptions = {}): Promise<Live> => {
    const accounts = salonAccounts(salon);
    accounts.lists.rail.mockResolvedValue({
      groups: [group('News', 1, [MONDAY]), group('Films', 2, [BACKUP])],
      notes: [],
    });
    accounts.lists.channels.mockResolvedValue({ rows: ROWS.slice(0, 3), notes: [] });
    return start(salon, { uiMode: 'tv', ...options }, accounts);
  };

  it('Salon’s own, the countries set in under the open entry, and the wall with its name', async () => {
    const l = await onTv();
    expect(railNames(l)).toEqual([
      'Arabic · General',
      'Arabic · General · Egypt',
      'Arabic · General · Morocco',
      'Arabic · Sport',
      'French · News',
      liveEn['live.salon.to.provider'],
    ]);
    const set = (name: string): boolean => l.row(name).className.includes('under');
    expect([set('Arabic · General'), set('Egypt'), set('Arabic · Sport')]).toEqual([
      false,
      true,
      false,
    ]);
    await press(l, 'left');
    expect(l.focused()).toBe('rail');
    expect(wall(l)[0]).toBe('Arabic · General');
    expect(wall(l).join(' ')).toContain('6 channels');
  });

  it('the wall names the country with its entry, in French', async () => {
    const l = await onTv(answered(), { locale: 'fr-FR' });
    await press(l, 'left', 'down');
    await rested(l);
    expect(wall(l)[0]).toBe('Arabe · Généralistes · Égypte');
  });

  it('the remote stays on the entry it is on while the countries above it leave', async () => {
    const l = await onTv();
    await press(l, 'left', 'down', 'down', 'down');
    expect(railNames(l)[l.index() ?? -1]).toBe('Arabic · Sport');
    await rested(l);
    expect(railNames(l)).toEqual([
      'Arabic · General',
      'Arabic · Sport',
      'French · News',
      liveEn['live.salon.to.provider'],
    ]);
    expect([l.focused(), railNames(l)[l.index() ?? -1]]).toEqual(['rail', 'Arabic · Sport']);
    await press(l, 'up');
    expect(railNames(l)[l.index() ?? -1]).toBe('Arabic · General');
    await rested(l);
    expect(railNames(l)).toHaveLength(6);
    expect(railNames(l)[l.index() ?? -1]).toBe('Arabic · General');
  });

  it('the way to the providers’ list opens on OK alone, and back', async () => {
    const l = await onTv();
    await press(l, 'left', 'down', 'down', 'down', 'down', 'down');
    await rested(l);
    expect(railNames(l)[l.index() ?? -1]).toBe(liveEn['live.salon.to.provider']);
    expect(wall(l)).toEqual([liveEn['live.salon.to.provider'], liveEn['live.salon.way']]);
    // Right goes to the channels that are there.
    await press(l, 'right');
    expect(railNames(l)[0]).toBe('Arabic · General');
    expect(l.focused()).toContain('channels-');
    await press(l, 'left', 'down', 'down', 'down', 'down', 'down', 'ok');
    expect(railNames(l)).toEqual([liveEn['live.salon.to.salon'], 'News', 'Films']);
    expect(l.focused()).toBe('channels-en%20news');
    await press(l, 'left', 'up', 'ok');
    expect(railNames(l)[0]).toBe('Arabic · General');
    expect(l.focused()).toContain('channels-');
  });

  it('Left: the languages; Down and Right go to the same theme of the next one (ADR-0024 §2)', async () => {
    const salon = answered();
    const l = await onTv(salon);
    salon.setRail(railOf([...ENTRIES, entry('live/fr/sport', 5)]));
    salon.setChannels('live/fr/sport', channelsOf(ROWS));
    await settle();
    await press(l, 'left', 'down', 'down', 'down', 'left');
    expect([l.focused(), l.index()]).toEqual(['languages-list', 0]);
    // Nothing opens while one chooses, not even the row that Left was pressed on.
    await rested(l);
    expect(salon.opened).toEqual(['live/ar/general']);
    await press(l, 'down', 'right');
    expect(l.focused()).toBe('rail');
    expect(railNames(l)[l.index() ?? -1]).toBe('French · Sport');
    expect(salon.opened).toEqual(['live/ar/general', 'live/fr/sport']);
    await press(l, 'right');
    expect(l.focused()).toContain('channels-');
  });

  it('the languages: Back goes to the row, one without the theme opens on its first entry', async () => {
    const salon = answered();
    const l = await onTv(salon);
    await press(l, 'left', 'down', 'left', 'left');
    expect(l.focused()).toBe('languages-list');
    l.press('back');
    await settle();
    expect([l.focused(), railNames(l)[l.index() ?? -1]]).toEqual([
      'rail',
      'Arabic · General · Egypt',
    ]);
    await press(l, 'left', 'down', 'ok');
    expect(railNames(l)[l.index() ?? -1]).toBe('French · News');
    // Up leaves them for the top line: the rail is back.
    await press(l, 'left', 'up', 'up');
    expect(railNames(l)).toHaveLength(4);
  });

  it('a late account brings a language while one chooses: the focus stays on the one it is on', async () => {
    const salon = answered();
    salon.setRail(railOf([SPORT, FRENCH], { settled: false, waiting: [BACKUP] }));
    salon.setChannels('live/ar/sport', channelsOf(ROWS));
    const l = await onTv(salon);
    await press(l, 'left', 'left', 'down');
    expect([l.focused(), l.index()]).toEqual(['languages-list', 1]);
    salon.setRail(railOf([GENERAL, SPORT, entry('live/en/news', 6), FRENCH]));
    await settle();
    expect(l.focused()).toBe('languages-list');
    await press(l, 'ok');
    expect(railNames(l)[l.index() ?? -1]).toBe('French · News');
  });

  it('a list still being read: “and more” on the wall, and how far under the list', async () => {
    const salon = answered();
    salon.setChannels('live/ar/general', channelsOf(ROWS, { read: 1, lists: 3, rest: 'coming' }));
    const l = await onTv(salon);
    await press(l, 'left');
    expect(wall(l).join(' ')).toContain('6 channels and more');
    salon.setChannels('live/ar/general', channelsOf(ROWS));
    await settle();
    expect(wall(l).join(' ')).not.toContain('and more');
  });

  it('rows that leave and come back: the focus is on the same channel', async () => {
    const salon = answered();
    const l = await onTv(salon);
    await press(l, 'down', 'down', 'down');
    const at = [l.focused(), l.index()];
    expect(at[1]).toBe(3);
    salon.setChannels('live/ar/general', { s: 'loading' });
    await settle();
    salon.setChannels('live/ar/general', channelsOf(ROWS));
    await settle();
    expect([l.focused(), l.index()]).toEqual(at);
  });
});

describe('Hide on an entry of Salon’s (AC12)', () => {
  /** The rail draws itself again without what is hidden, as the core's does. */
  function hiding(): FakeSalon {
    const salon = answered();
    const left = new Set(ENTRIES);
    salon.hide.mockImplementation((id) => {
      for (const each of left) if (each.category.id === id) left.delete(each);
      salon.setRail(railOf([...left]));
      return Promise.resolve();
    });
    return salon;
  }
  const choices = (l: Live) => l.shell.context.stage?.parts.choices.get() ?? null;
  const hide = async (l: Live): Promise<void> => {
    sync(() => choices(l)?.rows[0]?.onChoose());
    await settle();
  };

  it.each(['tv', 'desktop', 'touch'] as const)(
    'the %s: the entry leaves the list, the next opens, and the words say what stays',
    async (uiMode) => {
      const salon = hiding();
      const accounts = salonAccounts(salon);
      const l = await start(salon, { uiMode, viewport: FOLD }, accounts);
      expect(plain(choices(l)?.heading)).toBe('Arabic · General');
      await hide(l);
      expect(salon.hide).toHaveBeenCalledExactlyOnceWith('live/ar/general');
      // Its lists are left alone: a hundred categories of the accounts would go with them.
      expect(accounts.lists.hide).not.toHaveBeenCalled();
      expect(railNames(l)[0]).toBe('Arabic · Sport');
      expect(plain(choices(l)?.heading)).toBe('Arabic · Sport');
      expect(plain(document.body.textContent)).toContain(
        'Arabic · General is off the list. Its channels stay',
      );
      // Three sentences: there after a confirmation's 3 s, gone after 8.
      const said = () => plain(document.body.textContent).includes('is off the list');
      sync(() => l.clock.advance(7_900));
      expect(said()).toBe(true);
      sync(() => l.clock.advance(200));
      expect(said()).toBe(false);
    },
  );

  it('a right click on another one: its own name over the menu, and the open one stays', async () => {
    const salon = hiding();
    const l = await start(salon);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => void l.row('French · News').dispatchEvent(menu));
    await settle();
    expect(plain(document.querySelector('[role="dialog"] h2')?.textContent)).toBe('French · News');
    sync(() => l.button(languagesEn['languages.options.hide']).click());
    await settle();
    expect(salon.hide).toHaveBeenCalledExactlyOnceWith('live/fr/news');
    expect(l.heading()).toBe('Arabic · General · 6 channels');
  });

  it('not a country, not the way to the other list, not the last entry', async () => {
    const salon = hiding();
    const l = await start(salon);
    await click(l.row('Egypt'));
    expect(choices(l)).toBeNull();
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => void l.row(liveEn['live.salon.to.provider']).dispatchEvent(menu));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await click(l.row('Arabic · General'));
    await hide(l);
    await hide(l);
    expect(railNames(l)).toEqual(['French · News', liveEn['live.salon.to.provider']]);
    expect(choices(l)).toBeNull();
  });

  it('a device that keeps nothing: the words say when it is back, not that it is shown', async () => {
    const salon = answered();
    salon.hide.mockRejectedValue(new Error('full'));
    const l = await start(salon);
    await hide(l);
    expect(plain(document.body.textContent)).toContain(
      'This device couldn’t save the choice: Arabic · General will be back',
    );
  });
});
