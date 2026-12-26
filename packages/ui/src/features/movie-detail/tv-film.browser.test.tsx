// The film's page on the TV laid out in a real Chromium with the real stylesheets (UI-16; 05 §3.2, §4.8,
// §7.8): the boxes of 05, nothing cut, nothing over another, with long, Arabic and French words; the rail
// that waits under the keys, and the table that rises for it. What the page does is tv-film.test.tsx's.
// Placeholders only.
import type { ItemSummary, MovieDetail } from '@salon/core/domain';
import { accountIdFromBytes, itemKeyOf } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { fakeShowLibrary } from '../series-detail/test-support.tsx';
import {
  ACCOUNT,
  cached,
  chosenFilm,
  detail,
  detailCatalogue,
  fakePages,
  listOf,
  OTHER,
  routeSelector,
  settle,
  startDetail,
  stopDetails,
  type Detail,
} from './test-support.tsx';
import {
  box,
  control,
  drawn,
  frames,
  picture,
  styled,
  TV_SIZES,
  yielding,
} from './tv-page.test-support.ts';

beforeAll(() => styled());
afterEach(stopDetails);

const LONG = 'An example film whose long title goes on and on until the end of the night';
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const PLOT =
  'A keeper of an invented lighthouse finds, on the night of a storm, that somebody answers her signals from an island that every map calls empty, and that the light has been moving closer for days.';

interface Page {
  readonly size?: readonly [number, number];
  readonly film?: Partial<ItemSummary>;
  readonly detail?: Partial<MovieDetail>;
  /** Seconds into it. */
  readonly at?: number;
  readonly alone?: boolean;
  /** The nickname of the account in use, one of three. */
  readonly account?: string;
  /** Another app stands before Play. */
  readonly led?: boolean;
  readonly pseudo?: boolean;
}

async function open(options: Page = {}): Promise<Detail> {
  const [width, height] = options.size ?? [1920, 1080];
  await page.viewport(width, height);
  const films = Array.from({ length: 14 }, (_, i) =>
    chosenFilm(String(i + 1), {
      title: `Example film ${String(i + 1)}`,
      image: drawn(185, 278, i * 47),
    }),
  );
  const film = { ...(films[2] as ItemSummary), ...options.film };
  films[2] = film;
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockImplementation((id) =>
    Promise.resolve(
      cached(detail(id, { plot: PLOT, backdrop: drawn(1280, 720, 210), ...options.detail })),
    ),
  );
  const key = itemKeyOf(ACCOUNT.libraryKey, 'movie', film.id);
  const library = fakeShowLibrary(
    options.at === undefined
      ? new Map()
      : new Map([
          [key, { positionSec: options.at, durationSec: 6120, watched: false, updatedAt: 1 }],
        ]),
  );
  const d = await startDetail({
    uiMode: 'tv',
    locale: options.pseudo === true ? 'en-GB' : 'fr-FR',
    pseudo: options.pseudo === true,
    ...(options.led === true ? { playability: routeSelector('android-browser') } : {}),
    catalogue,
    ...(options.account === undefined
      ? {}
      : {
          accounts: fakePages(
            [options.account, 'Example D', 'Example E'].map((nickname, i) => ({
              ...(i === 0 ? ACCOUNT : OTHER),
              id: i === 0 ? ACCOUNT.id : accountIdFromBytes(new Array<number>(16).fill(i)),
              nickname,
              catalogue,
            })),
          ),
        }),
    library: { ...library.service, continueWatching: writable([]) },
  });
  if (options.led === true) d.playback.externalOptions.mockReturnValue(['android-intent']);
  await d.choose(film, options.alone === true ? undefined : listOf(films, 2));
  await settle();
  await document.fonts.ready;
  await frames();
  return d;
}

const table = (): number => box(document.querySelector('main')).top - 2;

describe('the film’s page on the TV (05 §4.8)', () => {
  for (const size of TV_SIZES) {
    it(`${String(size[0])} px: the words over the table, the keys on it, the row out of sight`, async () => {
      const d = await open({ size, at: 3000 });
      await picture(`film-${String(size[0])}`);
      expect(table()).toBeCloseTo(768, 0);
      const keys = ['play', 'favourite', 'startover', 'options'].map((id) => box(control(id)));
      for (const key of keys) {
        expect(key.top).toBeCloseTo(880, -1);
        expect(key.bottom - key.top).toBeCloseTo(104, 0);
      }
      expect(keys[0]?.left).toBeCloseTo(96, 0);
      for (const [i, next] of keys.slice(1).entries()) {
        expect(next.left - (keys[i]?.right ?? 0)).toBeCloseTo(24, 0);
      }
      const plot = box(control('wall/plot'));
      expect(plot.bottom).toBeLessThan(768);
      expect(d.focused()).toBe('play');
    });
  }

  for (const size of TV_SIZES) {
    it(`${String(size[0])} px, three accounts: the rating and the genre give way, the account’s name is whole (US-69)`, async () => {
      const film = { year: 2021, rating: 7.4 };
      await open({ size, account: 'Example C', film, detail: { genre: 'Science-fiction' } });
      await picture(`film-account-${String(size[0])}`);
      const { text, whole } = yielding();
      expect(text).toBe('2021, 1 h 42, Science-fiction, Example C');
      expect([whole[0], whole[2]]).toEqual([true, true]);
    });
  }

  it('three accounts: a nickname as long as it gets is whole too, on an ordinary film', async () => {
    const film = { year: 2021, rating: 7.4 };
    await open({ account: 'La maison de vacances', film, detail: { genre: 'Drame' } });
    await picture('film-account-long');
    const { text, whole } = yielding();
    // No room for more than a letter of the genre: it goes.
    expect(text).toBe('2021, 1 h 42, La maison de vacances');
    expect(whole).toEqual([true, true, true]);
  });

  it('Down: the table rises, the wall names the poster', async () => {
    const d = await open({ at: 3000 });
    d.press('down');
    await frames();
    await picture('film-category');
    expect(table()).toBeCloseTo(376, 0);
    const rail = box(control('category'));
    expect(rail.bottom).toBeLessThanOrEqual(1080);
    expect(d.wall()).toContain('Example film 4');
  });

  it('the longest: a title on two lines, chips, a notice, keys in French', async () => {
    await open({ film: { title: LONG, name: `FR - ${LONG} VOSTFR 4K` } });
    await picture('film-long');
    expect(box(control('wall/plot')).bottom).toBeLessThan(768);
  });

  it.each([false, true])(
    'the widest row, something before Play in a film begun: it holds (35 %% longer: %s)',
    async (pseudo) => {
      await open({ led: true, at: 3000, film: { container: 'avi' }, pseudo });
      const keys = [...document.querySelectorAll('[data-focus-id$="/actions"] button')];
      expect(keys).toHaveLength(4);
      // As wide as the other lead, "Play another version", with a character to spare.
      expect(Math.max(...keys.map((key) => key.getBoundingClientRect().right))).toBeLessThan(1800);
    },
  );

  it('More and the sheet about the film', async () => {
    const d = await open({ at: 3000, film: { title: LONG, name: `FR - ${LONG} VOSTFR 4K` } });
    d.press('up');
    await frames();
    await picture('film-plot');
    d.press('ok');
    d.press('ok', 'up');
    await frames();
    await picture('film-about');
    expect(d.focused()).toBe('about.text');
    d.press('back');
    await frames();
    expect(d.focused()).toBe('wall/plot');
    d.press('down');
    for (let i = 0; i < 3; i++) d.press('right');
    expect(d.focused()).toBe('options');
    d.press('ok');
    d.press('ok', 'up');
    await frames();
    await picture('film-more');
  });

  it('an Arabic title is whole', async () => {
    await open({ film: { title: ARABIC, name: ARABIC } });
    await picture('film-arabic');
    const title = document.querySelector('h1');
    expect(title?.scrollHeight).toBeLessThanOrEqual((title?.clientHeight ?? 0) + 1);
  });

  it('a film with nothing but a title: its page is as calm', async () => {
    await open({
      alone: true,
      film: { name: 'Example film', title: 'Example film' },
      detail: { plot: '', genre: '', durationSec: 0, backdrop: '', director: '', cast: '' },
    });
    await picture('film-bare');
    expect(table()).toBeCloseTo(768, 0);
    expect(box(control('wall/plot')).bottom).toBeLessThan(768);
  });
});
