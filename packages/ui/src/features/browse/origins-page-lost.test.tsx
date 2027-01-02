// The rail by language and by year when the page's own part doesn't come, the one of touch and the laptop
// (UI-22 c): today's rail stands there, and the TV's, which needs none of it, is as it was. Its own file, as
// ./origins-lost.test.tsx. Placeholders only: every title is made up.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { warmUp } from '../../shell/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { railOf } from '../live/salon.test-support.ts';
import { filmsOf, MONDAY } from './grouped.test-support.ts';
import { accounts, answered } from './origins.test-support.ts';
import { cardFor, titlesEntry, titlesOf } from './salon.test-support.ts';
import { settle, startBrowse, stopBrowses, sync } from './test-support.tsx';

vi.mock('./origins-page.tsx', () => {
  throw new Error('the file didn’t come');
});
warmUp(() => import('./origins-model.ts'));

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

it('the laptop has today’s rail; the TV’s look, chosen then, has the rail by language', async () => {
  const fake = answered({ today: railOf([titlesEntry('movie/all/2026', null)]) });
  fake.salon.setTitles('movie/all/2026', titlesOf(filmsOf(MONDAY, 8).map((item) => cardFor(item))));
  const b = await startBrowse({ uiMode: 'desktop', accounts: accounts(), salon: fake.salon });
  await vi.waitFor(() => expect(b.heading()).toBe('Films 2026 · 8 films'));
  // No library here keeps the choice; the look changes all the same.
  const look = (to: 'tv' | 'desktop'): void =>
    sync(() => void b.shell.context.ui.choose(to).catch(() => undefined));
  look('tv');
  await settle();
  await vi.waitFor(() => expect(b.heading()).toBe('Arabic · 80 films'));
  look('desktop');
  await settle();
  await vi.waitFor(() => expect(b.heading()).toBe('Films 2026 · 8 films'));
});
