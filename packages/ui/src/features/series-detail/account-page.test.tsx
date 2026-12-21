// The series page and the player of another saved account (US-69 AC3; ADR-0020 §12; 05 §4.9) in the
// real shell: the page reads that account's series, its meta line ends with the account's name, an
// episode plays from it, and the player's next episode comes from its catalogue too. An account
// no longer saved never shows the account in use's series. Placeholders only.
import { itemKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { fakePages, OTHER } from '../movie-detail/test-support.tsx';
import {
  ACCOUNT,
  cached,
  chosenShow,
  season,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  sync,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopShows();
  dom.restore();
});

async function start() {
  const mine = showCatalogue();
  const theirs = showCatalogue();
  mine.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, 1))));
  theirs.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, 3))));
  const accounts = fakePages([
    { ...ACCOUNT, nickname: 'Main', catalogue: mine },
    { ...OTHER, nickname: 'Backup', catalogue: theirs },
  ]);
  const d = await startShow({ catalogue: mine, accounts });
  return { d, mine, theirs, accounts };
}

describe('the series page of another account (AC3)', () => {
  it('its route, its episodes, its name at the end of the meta line; an episode plays from it', async () => {
    const { d, mine, theirs } = await start();
    const { navigation } = d.shell.context;
    sync(() => void d.feature.open(navigation, chosenShow('42'), OTHER.id));
    await settle();
    expect(navigation.path.get()).toBe(`/show/42?acc=${OTHER.id}`);
    expect(mine.seriesDetail).not.toHaveBeenCalled();
    expect(d.host.querySelector('h1 + p')?.textContent).toMatch(/·Backup$/);
    expect(d.text()).toContain('Episode Title 1.3');
    const row = [...d.host.querySelectorAll('button')].find(
      (each) => each.textContent?.includes('Episode Title 1.2') === true,
    );
    sync(() => row?.click());
    await settle();
    expect(navigation.path.get()).toBe(`/play/episode/102?acc=${OTHER.id}`);
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: itemKeyOf(OTHER.libraryKey, 'episode', '102'),
    });
    // The player, over the same account: only its catalogue is asked.
    expect(theirs.seriesDetail).toHaveBeenCalled();
    expect(mine.seriesDetail).not.toHaveBeenCalled();
  });

  it('the account in use’s page ends with its own name', async () => {
    const { d } = await start();
    await d.choose(chosenShow('42'));
    expect(d.host.querySelector('h1 + p')?.textContent).toMatch(/·Main$/);
  });

  it('an account no longer saved: never the account in use’s series under its route', async () => {
    const { d, mine, accounts } = await start();
    accounts.remove(OTHER.id);
    // This shell has no Home for the route to open instead (account-routes.ts): the page fails.
    await d.open(`/show/42?acc=${OTHER.id}`);
    expect(d.host.textContent).not.toContain('Episode Title');
    expect(mine.seriesDetail).not.toHaveBeenCalled();
  });
});
