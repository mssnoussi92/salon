// Language chips on the series page (US-29a; PRD US-29 AC2; 05 §4.9, §4.18) and "Subtitles may not
// show on this device" (US-44 AC9) in the real shell, focus engine, page and kit: every chip at the
// head of the facts, from the section's categories; the notice for a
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
import {
  cached,
  categories,
  chosenShow,
  episode,
  phone,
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

/** The chips' line on the wall, or on touch the page's line of facts, which they begin. */
const meta = (host: HTMLElement): Element | null =>
  host.querySelector(`.${badgeStyles['chipRow'] ?? 'none'}`)?.parentElement?.parentElement ?? null;
const chipsOf = (element: Element | null): string[] =>
  [...(element?.querySelector(`.${badgeStyles['chipRow'] ?? 'none'}`)?.children ?? [])].map(
    (chip) => chip.textContent ?? '',
  );

describe('the series page’s chips (05 §4.9, §4.18)', () => {
  it('every chip on a line of its own over the facts, never a focus stop', async () => {
    const d = await page(['100', '101'], {});
    const line = meta(d.host);
    // Dub AR replaces AR (05 §4.18).
    expect(chipsOf(line)).toEqual(['Sub', 'Dub AR']);
    expect(spokenText(line ?? d.host)).toBe('Subtitled, Dubbed in Arabic');
    expect(d.facts()[0]).toBe('2016, rated 8.1');
    expect(line?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('wall/main');
  });

  it('the phone: first on the line of facts', async () => {
    phone();
    const d = await page(['101'], { uiMode: 'touch' });
    expect(chipsOf(d.host)).toEqual(['Sub']);
    expect(d.facts()[0]).toMatch(/^Sub.*20168[.]1/);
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

  it('its marks join the chips; About has its other tags and the raw name', async () => {
    const d = await marked();
    const line = meta(d.host);
    expect(chipsOf(line)).toEqual(['Sub', 'Dub AR']);
    expect(d.text()).not.toContain('MULTI');
    expect(d.focused()).toBe('wall/main');
    const about = await d.about();
    expect(about).toMatch(/MULTI.*4K/);
    expect(about).toContain(`${movieEn['movie.raw.name']}${RAW}`);
  });

  it('the phone and French', async () => {
    phone();
    const d = await marked({ uiMode: 'touch', locale: 'fr-FR' });
    expect(await d.about()).toContain(`${movieFr['movie.raw.name']}${RAW}`);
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
    const about = await d.about();
    expect(about).toMatch(/MULTI.*4K/);
    expect(about).toContain(`${movieEn['movie.raw.name']}${RAW}`);
  });

  it('a series named as its title says neither', async () => {
    const d = await page(['100'], {});
    expect(await d.about()).not.toContain(movieEn['movie.raw.name']);
  });
});

describe('"Subtitles may not show on this device" (US-44 AC9)', () => {
  const NOTICE = tracksEn['tracks.notice'];

  it('a subtitled series whose next episode is an MKV, on a device that can’t show its subtitles', async () => {
    const d = await page(['101'], { container: 'mkv', tracks: trackService(['mkv']) });
    const notice = [...d.host.querySelectorAll('main p')].find((p) => p.textContent === NOTICE);
    expect(notice).toBeDefined();
    expect(notice?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('wall/main');
  });

  it('none for MP4 episodes, or a series without the Sub chip', async () => {
    const mp4 = await page(['101'], { tracks: trackService(['mkv']) });
    expect(mp4.text()).not.toContain(NOTICE);
    stopShows();
    const dubbed = await page(['100'], { container: 'mkv', tracks: trackService(['mkv']) });
    expect(dubbed.text()).not.toContain(NOTICE);
  });
});
