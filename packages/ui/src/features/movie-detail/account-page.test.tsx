// The film page of another saved account (US-69 AC7; ADR-0020 §12; 05 §4.8) in the real shell: the
// route names the account, the page reads that account's catalogue and never the one in use's, ends
// its meta line with the account's name, and Play plays from it; ☆ shows on a page of the same host
// only (CORE-11c); a removed account's route opens Home's place; one saved account: as before.
// Placeholders only.
import { appError, AppFailure, itemKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountPages } from '../../shell/types.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from './messages.en.ts';
import {
  ACCOUNT,
  cached,
  chosenFilm,
  detail,
  detailCatalogue,
  fakePages,
  OTHER,
  settle,
  startDetail,
  stopDetails,
  sync,
  type Detail,
  type DetailCatalogue,
  type DetailOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  dom.restore();
});

/** The meta line, its non-breaking spaces as plain ones. */
const meta = (d: Detail): string =>
  (d.host.querySelector('h1 + p')?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
const ofOther = `/movie/42?acc=${OTHER.id}`;

interface Pair {
  readonly d: Detail;
  readonly mine: DetailCatalogue;
  readonly theirs: DetailCatalogue;
  readonly accounts: ReturnType<typeof fakePages>;
}

/** "Main" in use and "Backup" on another host, each with its own film 42. */
async function start(options: Partial<DetailOptions> = {}, other = OTHER): Promise<Pair> {
  const mine = detailCatalogue();
  const theirs = detailCatalogue();
  mine.movieDetail.mockResolvedValue(cached(detail('42', { genre: 'Mine' })));
  const summary = chosenFilm('42', { title: 'Their film', year: 1999 });
  theirs.movieDetail.mockResolvedValue(cached(detail('42', { genre: 'Theirs', summary })));
  const accounts = fakePages([
    { ...ACCOUNT, nickname: 'Main', catalogue: mine },
    { ...other, nickname: 'Backup', catalogue: theirs },
  ]);
  const d = await startDetail({ catalogue: mine, accounts, ...options });
  return { d, mine, theirs, accounts };
}

describe('the film page of another account (AC7)', () => {
  it('the opener names it in the route; its details come from its catalogue; the meta line ends with its name', async () => {
    const { d, mine, theirs } = await start();
    const { navigation } = d.shell.context;
    sync(() => void d.feature.open(navigation, chosenFilm('42'), OTHER.id));
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe(`#${ofOther}`);
    expect(ofOther).not.toMatch(/Backup|example/);
    // The list's item at once, handed over for this account.
    expect(d.host.querySelector('h1')?.textContent).toBe('Film 42');
    expect(theirs.movieDetail).toHaveBeenCalledOnce();
    expect(mine.movieDetail).not.toHaveBeenCalled();
    expect(meta(d)).toBe('2021·1 h 42 min·★ 7.2Rated 7.2 out of 10·Theirs·Backup');
  });

  it('Play plays from it, under its own library key, and the player’s route names it', async () => {
    const { d } = await start();
    sync(() => void d.feature.open(d.shell.context.navigation, chosenFilm('42'), OTHER.id));
    await settle();
    sync(() => d.button(movieEn['movie.play']).click());
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe(`/play/movie/42?acc=${OTHER.id}`);
    expect(d.playback.play).toHaveBeenCalledOnce();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: itemKeyOf(OTHER.libraryKey, 'movie', '42'),
    });
  });

  it('the account in use: no acc, its catalogue, its own name; the same ID of the other account isn’t mixed up', async () => {
    const { d, mine, theirs } = await start();
    await d.choose(chosenFilm('42'));
    expect(d.shell.context.navigation.path.get()).toBe('/movie/42');
    expect(meta(d)).toBe('2021·1 h 42 min·★ 7.2Rated 7.2 out of 10·Mine·Main');
    expect(theirs.movieDetail).not.toHaveBeenCalled();
    // The other's film 42 by its path: from its own details, not from what the list handed over.
    await d.open(ofOther);
    expect(theirs.movieDetail).toHaveBeenCalledOnce();
    expect(mine.movieDetail).toHaveBeenCalledOnce();
    expect(d.host.querySelector('h1')?.textContent).toBe('Their film');
    expect(meta(d)).toBe('1999·1 h 42 min·★ 7.2Rated 7.2 out of 10·Theirs·Backup');
  });

  it('an error about it offers its Replace details, not the account in use’s', async () => {
    const { d, theirs } = await start();
    theirs.movieDetail.mockRejectedValue(new AppFailure(appError('AUTH_REFUSED', 'load-detail')));
    await d.open(ofOther);
    const navigate = vi.spyOn(d.shell.context.navigation, 'navigate');
    sync(() => d.button('Replace details').click());
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`/accounts/${OTHER.id}/replace`);
  });

  it('☆ on a page of the same host, not on another host’s, whose library isn’t loaded', async () => {
    const { d } = await start({ library: testLibrary().service });
    await d.open(ofOther);
    expect(() => d.button(movieEn['movie.favourite'])).toThrow();
    stopDetails();
    const same = await start(
      { library: testLibrary().service },
      { ...OTHER, libraryKey: ACCOUNT.libraryKey },
    );
    await same.d.open(ofOther);
    expect(same.d.button(movieEn['movie.favourite'])).toBeDefined();
  });

  it('one saved account: no name on the page', async () => {
    const mine = detailCatalogue();
    mine.movieDetail.mockResolvedValue(cached(detail('42')));
    const accounts: AccountPages = fakePages([{ ...ACCOUNT, nickname: 'Main', catalogue: mine }]);
    const d = await startDetail({ catalogue: mine, accounts });
    await d.choose(chosenFilm('42'));
    expect(meta(d)).toBe('2021·1 h 42 min·★ 7.2Rated 7.2 out of 10·Drama, Comedy');
  });
});
