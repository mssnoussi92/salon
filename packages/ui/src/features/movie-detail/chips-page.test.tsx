// Language chips on the film page (US-29a; PRD US-29 AC2; 05 §4.8, §4.18) and "Subtitles may not
// show on this device" (US-44 AC9) in the real shell, focus engine, page and kit: every chip first
// on the tags line, before MULTI and the playability badge, from the section's categories; a page
// opened by its path gets them once both arrive; the notice for a subtitled MKV film on a device
// that can't show its subtitles, never a focus stop; what the list's name says, kept when the details'
// name says less (US-29b); French; touch. Placeholders only.
import type { Category } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import badgeStyles from '../../components/badges.module.css';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from '../tracks/messages.en.ts';
import { tracksFr } from '../tracks/messages.fr.ts';
import { movieEn } from './messages.en.ts';
import {
  cached,
  categories,
  chosenFilm,
  detail,
  detailCatalogue,
  routeSelector,
  settle,
  startDetail,
  stopDetails,
  trackService,
  type DetailCatalogue,
  type DetailOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  vi.unstubAllGlobals();
  dom.restore();
});

/** "FR | Example", "Example [subtitled]", one "not sure", as CORE-18a tags them. */
const TAGGED: readonly Category[] = categories(3).map((category, i) => ({
  ...category,
  langTags: ([['fr'], ['sub'], []] as const)[i] ?? [],
}));

function catalogueWith(o: { readonly categories?: boolean } = {}): DetailCatalogue {
  const catalogue = detailCatalogue();
  if (o.categories !== false) catalogue.categories.mockResolvedValue(cached([...TAGGED]));
  catalogue.movieDetail.mockResolvedValue(cached(detail('42', { tags: ['MULTI', '4K'] })));
  return catalogue;
}

const NOTICE = tracksEn['tracks.notice'];

/** The line the chips stand on: the wall's, or the page's on touch. */
const lineOf = (host: HTMLElement): Element | null =>
  host.querySelector(`.${badgeStyles['chipRow'] ?? 'none'}`)?.parentElement?.parentElement ?? null;

/** Its parts, each as its words. */
function tagLine(host: HTMLElement): string[] {
  const line = lineOf(host);
  return [...(line?.children ?? [])].map((part) => {
    const chips = part.querySelector(`.${badgeStyles['chipRow'] ?? 'none'}`);
    return chips === null
      ? (part.textContent ?? '')
      : [...chips.children].map((chip) => chip.textContent).join(' ');
  });
}

async function page(container: string, options: DetailOptions = {}) {
  const d = await startDetail({ uiMode: 'desktop', catalogue: catalogueWith(), ...options });
  await d.choose(chosenFilm('42', { container, categoryIds: ['100', '101'] }));
  await settle();
  return d;
}

describe('the film page’s chips (05 §4.8, §4.18)', () => {
  it('every chip first, then the playability badge', async () => {
    const d = await page('avi', { playability: routeSelector() });
    expect(tagLine(d.host)).toEqual(['FR Sub', 'AVI · Doesn’t play on this device']);
    // Their spoken names for screen readers; the short words are hidden from them.
    const line = lineOf(d.host);
    expect(spokenText(line ?? d.host)).toMatch(/^French, Subtitled/);
    // Words, never focus stops (05 §4.18).
    expect(line?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('wall/play');
  });

  it('a film of one category: the category’s chips (a page shows them all)', async () => {
    const d = await startDetail({ uiMode: 'desktop', catalogue: catalogueWith() });
    await d.choose(chosenFilm('42', { categoryIds: ['100'] }));
    await settle();
    expect(tagLine(d.host)).toEqual(['FR']);
  });

  it('no chip for a category the classifier wasn’t sure of, or before the categories come', async () => {
    const unsure = await startDetail({ catalogue: catalogueWith() });
    await unsure.choose(chosenFilm('42', { categoryIds: ['102'] }));
    await settle();
    expect(tagLine(unsure.host)).toEqual([]);
    stopDetails();
    const waiting = await startDetail({ catalogue: catalogueWith({ categories: false }) });
    await waiting.choose(chosenFilm('42', { categoryIds: ['100'] }));
    await settle();
    expect(tagLine(waiting.host)).toEqual([]);
  });

  it('opened by its path (Home, a reload): the chips come with the detail’s categories', async () => {
    const catalogue = catalogueWith();
    catalogue.movieDetail.mockResolvedValue(
      cached(
        detail('42', {
          tags: [],
          summary: chosenFilm('42', { categoryIds: ['101'] }),
        }),
      ),
    );
    const d = await startDetail({ catalogue });
    await d.open('/movie/42');
    await settle();
    expect(tagLine(d.host)).toEqual(['Sub']);
  });

  it('in French: VOST, said « Sous-titré »', async () => {
    const d = await page('mp4', { locale: 'fr-FR' });
    expect(tagLine(d.host)[0]).toBe('FR VOST');
    expect(spokenText(d.host)).toContain('Français, Sous-titré');
  });

  it('on the phone: the same line under the facts', async () => {
    const d = await page('mp4', { uiMode: 'touch' });
    expect(tagLine(d.host)).toEqual(['FR Sub']);
  });
});

describe('what the clean title took off the name (US-29b)', () => {
  const RAW = 'Film 42 [مترجم] MULTI';
  /** The film as the list names it, before details whose own name is `name`. */
  async function named(name: string, tags: readonly string[], options: DetailOptions = {}) {
    const catalogue = catalogueWith();
    const summary = chosenFilm('42', { name });
    catalogue.movieDetail.mockResolvedValue(cached(detail('42', { summary, tags })));
    const d = await startDetail({ uiMode: 'desktop', catalogue, ...options });
    await d.choose(chosenFilm('42', { name: RAW, container: 'mkv' }));
    await settle();
    return d;
  }

  it('stays when the details’ name says less: the chip, the tag, the raw name, the notice', async () => {
    const d = await named('Film 42', [], { tracks: trackService(['mkv']) });
    expect(d.text()).toContain('A made-up plot'); // the details are in
    expect(tagLine(d.host)).toEqual(['FR Sub']);
    expect(d.text()).toContain(NOTICE);
    const about = await d.about();
    expect(about).toContain('MULTI');
    expect(about).toContain(`${movieEn['movie.raw.name']}${RAW}`);
  });

  it('with the details’ own tags after the list’s, each once', async () => {
    const d = await named('Film 42 Multi 4K', ['Multi', '4K']);
    expect(tagLine(d.host)).toEqual(['FR Sub']);
    expect((await d.about()).match(/multi/gi)).toHaveLength(2); // the tag and the raw name
  });

  it('shows before the details come', async () => {
    const catalogue = catalogueWith();
    catalogue.movieDetail.mockReturnValue(new Promise<never>(() => undefined));
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('42', { name: RAW }));
    await settle();
    expect(tagLine(d.host)).toEqual(['FR Sub']);
  });
});

describe('"Subtitles may not show on this device" (US-44 AC9; 05 §4.18)', () => {
  it('a subtitled MKV film on a device that can’t show its subtitles: the notice, and Play still works', async () => {
    const d = await page('mkv', { tracks: trackService(['mkv']) });
    const notice = [...d.host.querySelectorAll('main p')].find((p) => p.textContent === NOTICE);
    expect(notice).toBeDefined();
    expect(notice?.querySelector('svg')).not.toBeNull();
    expect(notice?.querySelector('button, [tabindex]')).toBeNull();
    expect(d.focused()).toBe('wall/play');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.playback.play).toHaveBeenCalledOnce();
  });

  it('none for another container, a film without the Sub chip, or a device without the rule', async () => {
    const mp4 = await page('mp4', { tracks: trackService(['mkv']) });
    expect(mp4.text()).not.toContain(NOTICE);
    stopDetails();
    const french = await startDetail({ catalogue: catalogueWith(), tracks: trackService(['mkv']) });
    await french.choose(chosenFilm('42', { container: 'mkv', categoryIds: ['100'] }));
    await settle();
    expect(french.text()).not.toContain(NOTICE);
    stopDetails();
    const none = await page('mkv');
    expect(none.text()).not.toContain(NOTICE);
  });

  it('in French', async () => {
    const d = await page('mkv', { locale: 'fr-FR', tracks: trackService(['mkv']) });
    expect(d.text()).toContain(tracksFr['tracks.notice']);
  });
});
