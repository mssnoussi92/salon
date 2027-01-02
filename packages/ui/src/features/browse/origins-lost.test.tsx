// The rail by language and by year when its file doesn't come, and the files that nobody needs (UI-22): what
// loads, on a page that has loaded nothing yet. Its own file, because a part that came once is there for good.
// Placeholders only: every title is made up.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { railOf } from '../live/salon.test-support.ts';
import { cardFor, titlesEntry, titlesOf } from './salon.test-support.ts';
import { filmsOf, MONDAY, together } from './grouped.test-support.ts';
import { fakeOrigins } from './origins.test-support.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  films,
  plain,
  settle,
  startBrowse,
  stopBrowses,
} from './test-support.tsx';
import { ownList } from './views.ts';

const asked = vi.hoisted(() => ({ times: 0 }));
vi.mock('./origins-model.ts', () => {
  asked.times += 1;
  throw new Error('the file didn’t come');
});

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

it('one account and no home server: what Salon’s own lists are drawn with isn’t loaded', async () => {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(films(4)));
  const b = await startBrowse({
    uiMode: 'tv',
    catalogue,
    salon: () => Promise.resolve(null),
  });
  expect(b.heading()).toBe('Category 1 · 4 films');
  expect(ownList.views.get()).toBeNull();
});

it('the rail’s file doesn’t come: today’s rail, whole, and the remote in it', async () => {
  const fake = fakeOrigins({ today: railOf([titlesEntry('movie/all/2026', null)]) });
  fake.salon.setTitles('movie/all/2026', titlesOf(filmsOf(MONDAY, 8).map((item) => cardFor(item))));
  const b = await startBrowse({ uiMode: 'tv', accounts: together(), salon: fake.salon });
  await vi.waitFor(() => expect(b.heading()).toBe('Films 2026 · 8 films'));
  await settle();
  expect(asked.times).toBeGreaterThan(0);
  expect(b.focused()?.startsWith('grid-')).toBe(true);
  expect(plain(b.host.querySelector('main nav')?.textContent)).toContain('Films 2026');
});
