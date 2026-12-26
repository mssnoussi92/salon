// Language chips on the series page (US-29a; PRD US-29 AC2; 05 §4.9, §4.18) and "Subtitles may not
// show on this device" (US-44 AC9) in the real shell, focus engine, page and kit: every chip at the
// end of the meta line ("4 seasons   [ Sub ]"), from the section's categories; the notice for a
// subtitled series whose next episode is an MKV on a device that can't show its subtitles; what the
// clean title took off the name (US-29b): its marks among the chips, its other tags after them, the
// provider's raw name under the plot; French. Placeholders only.
import type { Category } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import badgeStyles from '../../components/badges.module.css';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { trackService } from '../movie-detail/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { tracksEn } from '../tracks/messages.en.ts';
import styles from './series-detail.module.css';
import {
  cached,
  categories,
  chosenShow,
  episode,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  type ShowCatalogue,
  type ShowOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopShows();
  vi.unstubAllGlobals();
  dom.restore();
});

/** "AR | Example Series", "Example Series [subtitled]", as CORE-18a tags them. */
const TAGGED: readonly Category[] = categories(2, 'series').map((category, i) => ({
  ...category,
  langTags: ([['ar', 'dub-ar'], ['sub']] as const)[i] ?? [],
}));

function catalogueWith(container: string): ShowCatalogue {
  const catalogue = showCatalogue();
  catalogue.categories.mockResolvedValue(cached([...TAGGED]));
  catalogue.seriesDetail.mockResolvedValue(
    cached(showDetail('42', [episode(1, 1, { container }), episode(1, 2, { container })])),
  );
  return catalogue;
}

async function page(categoryIds: readonly string[], options: ShowOptions & { container?: string }) {
  const { container = 'mp4', ...rest } = options;
  const d = await startShow({ uiMode: 'desktop', catalogue: catalogueWith(container), ...rest });
  await d.choose(chosenShow('42', { categoryIds }));
  return d;
}

const meta = (host: HTMLElement): Element | null =>
  host.querySelector(`.${styles['meta'] ?? 'none'}`);
const chipsOf = (element: Element | null): string[] =>
  [...(element?.querySelector(`.${badgeStyles['chipRow'] ?? 'none'}`)?.children ?? [])].map(
    (chip) => chip.textContent ?? '',
  );

describe('the series page’s chips (05 §4.9, §4.18)', () => {
  it('every chip at the end of the meta line, after the facts, never a focus stop', async () => {
    const d = await page(['100', '101'], {});
    const line = meta(d.host);
    // Dub AR replaces AR (05 §4.18).
    expect(chipsOf(line)).toEqual(['Sub', 'Dub AR']);
    expect(spokenText(line ?? d.host)).toBe(
      '2016 Rated 8.1 out of 10 1 season Subtitled, Dubbed in Arabic',
    );
    expect(line?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('main');
  });

  it('desktop and the phone show them on the same line', async () => {
    const desktop = await page(['101'], { uiMode: 'desktop' });
    expect(chipsOf(meta(desktop.host))).toEqual(['Sub']);
    stopShows();
    const phone = await page(['101'], { uiMode: 'touch' });
    expect(chipsOf(meta(phone.host))).toEqual(['Sub']);
  });

  it('in French: VOST and Doublé AR', async () => {
    const d = await page(['100', '101'], { locale: 'fr-FR' });
    expect(chipsOf(meta(d.host))).toEqual(['VOST', 'Doublé AR']);
  });

  it('none for a category the classifier wasn’t sure of', async () => {
    const d = await page(['109'], {});
    expect(chipsOf(meta(d.host))).toEqual([]);
  });
});

describe('what the clean title took off the name (US-29b; PRD US-29 AC3)', () => {
  const RAW = 'Series 42 [مترجم] MULTI 4K';
  async function marked(options: ShowOptions = {}) {
    const d = await startShow({ uiMode: 'desktop', catalogue: catalogueWith('mp4'), ...options });
    await d.choose(chosenShow('42', { name: RAW, categoryIds: ['100'] }));
    return d;
  }

  it('its marks join the chips, its other tags follow them, the raw name is under the plot', async () => {
    const d = await marked();
    const line = meta(d.host);
    expect(chipsOf(line)).toEqual(['Sub', 'Dub AR']);
    expect(spokenText(line ?? d.host)).toBe(
      '2016 Rated 8.1 out of 10 1 season Subtitled, Dubbed in Arabic MULTI 4K',
    );
    expect(line?.querySelector('button, [tabindex]')).toBeNull();
    const last = d.host.querySelector(`.${styles['info'] ?? 'none'}`)?.lastElementChild;
    expect(last?.textContent).toBe(`${movieEn['movie.raw.name']}${RAW}`);
    // The provider's own words keep their direction in the line.
    expect(last?.querySelector('bdi')?.getAttribute('dir')).toBe('auto');
    expect(d.focused()).toBe('main');
  });

  it('the phone and French', async () => {
    const d = await marked({ uiMode: 'touch', locale: 'fr-FR' });
    expect(meta(d.host)?.textContent).toMatch(/MULTI4K$/);
    expect(d.text()).toContain(`${movieFr['movie.raw.name']}${RAW}`);
  });

  it('stays when the details’ name says less than the list’s', async () => {
    const catalogue = catalogueWith('mp4');
    const summary = chosenShow('42'); // "Series 42", nothing more
    catalogue.seriesDetail.mockResolvedValue(
      cached(showDetail('42', [episode(1, 1)], { summary })),
    );
    const d = await marked({ catalogue });
    expect(d.text()).toContain('A made-up plot'); // the details are in
    expect(chipsOf(meta(d.host))).toEqual(['Sub', 'Dub AR']);
    expect(meta(d.host)?.textContent).toMatch(/MULTI4K$/);
    expect(d.text()).toContain(`${movieEn['movie.raw.name']}${RAW}`);
  });

  it('a series named as its title says neither', async () => {
    const d = await page(['100'], {});
    expect(d.text()).not.toContain(movieEn['movie.raw.name']);
    expect(meta(d.host)?.lastElementChild?.className).toContain(styles['metaChips']);
  });
});

describe('"Subtitles may not show on this device" (US-44 AC9)', () => {
  const NOTICE = tracksEn['tracks.notice'];

  it('a subtitled series whose next episode is an MKV, on a device that can’t show its subtitles', async () => {
    const d = await page(['101'], { container: 'mkv', tracks: trackService(['mkv']) });
    const notice = d.host.querySelector(`.${styles['notice'] ?? 'none'}`);
    expect(notice?.textContent).toBe(NOTICE);
    expect(notice?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('main');
  });

  it('none for MP4 episodes, or a series without the Sub chip', async () => {
    const mp4 = await page(['101'], { tracks: trackService(['mkv']) });
    expect(mp4.text()).not.toContain(NOTICE);
    stopShows();
    const dubbed = await page(['100'], { container: 'mkv', tracks: trackService(['mkv']) });
    expect(dubbed.text()).not.toContain(NOTICE);
  });
});
