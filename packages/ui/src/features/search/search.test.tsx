// Search in the real shell, focus engine, virtual lists and kit (US-37; 05 §4.10): its place on the
// table and in the laptop's line, the field, the filter, the results, what stands in their place, Back,
// one account and several, French. happy-dom: what it looks like is looked at in a browser. Placeholders
// only.
import type { AppError } from '@salon/core/domain';
import { fail } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { settle } from '../../shell/test-support.tsx';
import { sync } from '../../shell/touch/test-support.tsx';
import {
  BACKUP,
  card,
  cards,
  found,
  MAIN,
  plain,
  startSearch,
  stopSearch,
  viewport,
  type SearchHarness,
  type SearchOptions,
} from './test-support.tsx';

let en: I18n;
let fr: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
});
afterEach(stopSearch);

/** On a phone held upright, unless told otherwise. */
function start(options: Partial<SearchOptions> = {}, size: [number, number] = [412, 915]) {
  viewport(...size);
  return startSearch({ i18n: en, ...options });
}

const SOME = {
  live: cards('live', 9),
  movie: cards('movie', 7),
  series: cards('series', 2),
};
const tab = (s: SearchHarness, id: string): HTMLElement | null => s.item(`/part.${id}`);
const selected = (s: SearchHarness): string =>
  s.element.querySelector('[data-focus-id*="/part."][aria-selected="true"]')?.textContent ?? '';

describe('its place', () => {
  it('is the fifth tab on touch, and the title’s line names it', async () => {
    const s = await start({ closed: true });
    expect(s.tabs().map((button) => button.textContent)).toEqual([
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Search',
    ]);
    sync(() => s.button('Search')?.click());
    await settle();
    expect(s.path()).toBe('/search');
    expect(s.title()?.textContent).toBe('Search');
  });

  it('is a magnifier before Home in the laptop’s line; the TV has nothing that leads to it yet', async () => {
    const laptop = await start({ mode: 'desktop', closed: true }, [1366, 768]);
    const tabs = [...laptop.element.querySelectorAll('[data-focus-id^="header/tab."]')];
    expect(tabs.map((each) => each.textContent)).toEqual([
      'Search',
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Settings',
    ]);
    stopSearch();
    const tv = await start({ mode: 'tv', closed: true }, [1920, 1080]);
    expect(tv.item('/tab.home')).not.toBeNull();
    expect(tv.item('/tab.search')).toBeNull();
  });

  it('asks for the search at the first visit, not before; one that didn’t load can be asked again', async () => {
    let asked = 0;
    const s = await start({
      closed: true,
      service: () => {
        asked += 1;
        return Promise.reject(new TypeError('offline'));
      },
    });
    expect(asked).toBe(0);
    sync(() => s.button('Search')?.click());
    await settle();
    expect(asked).toBe(1);
    sync(() => s.button('Try again')?.click());
    await settle();
    expect(asked).toBe(2);
  });
});

describe('the field', () => {
  it('gives the text as it is typed; ✕ empties it and keeps the keyboard', async () => {
    const s = await start();
    const input = s.input();
    expect(input.dir).toBe('auto');
    expect(input.maxLength).toBe(100);
    expect(s.button('Clear the text')).toBeUndefined();
    s.write('فيلم é');
    expect(s.search.type).toHaveBeenLastCalledWith('فيلم é');
    sync(() => s.button('Clear the text')?.click());
    expect(s.search.type).toHaveBeenLastCalledWith('');
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('signs without a word, which are never asked, leave the page saying what to do', async () => {
    const s = await start();
    s.write('!!!');
    expect(s.words()).toContain('Search channels, films and series.');
    // Words that nothing answered yet: nothing is said.
    s.write('film');
    expect(s.words()).not.toContain('Search channels, films and series.');
  });

  it('Cancel is there while it is edited: it empties the field and closes the keyboard', async () => {
    const s = await start();
    expect(s.button('Cancel')).toBeUndefined();
    s.write('film');
    sync(() => s.button('Cancel')?.click());
    expect(s.input().value).toBe('');
    expect(document.activeElement).not.toBe(s.input());
    expect(s.button('Cancel')).toBeUndefined();
  });

  it('the keyboard’s Search key asks at once and closes the keyboard, as a key or as the form’s', async () => {
    const s = await start();
    s.write('film');
    s.press('ok');
    expect(s.search.submit).toHaveBeenCalledOnce();
    expect(document.activeElement).not.toBe(s.input());
    s.write('films');
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    sync(() => s.element.querySelector('form')?.dispatchEvent(submit));
    expect(submit.defaultPrevented).toBe(true);
    expect(s.search.submit).toHaveBeenCalledTimes(2);
  });

  it('a finger that scrolls the results closes the keyboard', async () => {
    const s = await start();
    s.write('film');
    s.search.answer(found('film', SOME));
    const row = s.element.querySelector('[data-focus-id*="/row.live."]');
    sync(() => row?.dispatchEvent(new Event('touchmove', { bubbles: true })));
    expect(document.activeElement).not.toBe(s.input());
  });

  it('the laptop types at once: it stands on the wall, and it is the first thing focused', async () => {
    const s = await start({ mode: 'desktop' }, [1366, 768]);
    expect(s.focused()).toBe('s/wall/field');
    expect(document.activeElement).toBe(s.input());
    expect(s.button('Cancel')).toBeUndefined();
    s.search.answer(found('film', SOME));
    s.press('down');
    expect(s.focused()).toBe('s/part.all');
    s.press('down');
    expect(s.focused()).toBe('s/row.live');
    // Somebody is among the results now.
    expect(s.search.hold).toHaveBeenCalledWith('live', expect.any(Number));
    s.press('back');
    expect(s.focused()).toBe('s/wall/field');
    s.press('back');
    expect(s.path()).toBe('/home');
  });

  it('TV: focused, edited on OK, and Back leaves the keyboard first (05 §4.2)', async () => {
    const s = await start({ mode: 'tv' }, [1920, 1080]);
    expect(s.focused()).toBe('s/field');
    expect(document.activeElement).not.toBe(s.input());
    s.press('ok');
    expect(document.activeElement).toBe(s.input());
    s.press('back');
    expect(document.activeElement).not.toBe(s.input());
    expect(s.path()).toBe('/search');
    s.search.answer(found('film', SOME));
    s.press('down');
    expect(s.focused()).toBe('s/row.live');
  });
});

describe('the results', () => {
  it('All, on a phone: the first six channels as rows, the first films and series, and the way to the rest', async () => {
    const s = await start();
    s.write('a');
    s.search.answer(found('a', SOME));
    expect(s.titles()).toEqual(['Channels · 9', 'Films · 7', 'Series · 2']);
    expect(s.shown('live')).toHaveLength(6);
    expect(s.shown('movie')).toHaveLength(6);
    expect(s.shown('series')).toHaveLength(2);
    expect(s.button('Show all 2')).toBeUndefined();
    sync(() => s.button('Show all 9')?.click());
    expect(selected(s)).toBe('Channels');
    expect(s.shown('live')).toHaveLength(9);
    expect(s.titles()).toEqual([]);
  });

  it('the laptop’s rails hold them all: nothing to show all of', async () => {
    const s = await start({ mode: 'desktop' }, [1366, 768]);
    s.search.answer(found('a', SOME));
    expect(s.titles()).toEqual(['Channels · 9', 'Films · 7', 'Series · 2']);
    expect(s.words()).not.toContain('Show all');
    expect(s.shown('movie')).toHaveLength(7);
  });

  // In the table's slot, whose focus isn't the page's, and on the page on a phone held sideways.
  it.each([
    [412, 915, 'table/part.movie'],
    [884, 1104, 'table/part.movie'],
    [882, 344, 's/part.movie'],
  ])('a filter has its kind whole; Back is All again, then Home (%i × %i)', async (...size) => {
    const [width, height, at] = size;
    const s = await start({}, [width, height]);
    s.write('a');
    s.search.answer(found('a', SOME));
    // As a finger does it: the focus goes to the filter with the tap.
    s.tap(tab(s, 'movie'));
    expect(s.focused()).toBe(at);
    expect(selected(s)).toBe('Films');
    // A grid, as far as this window goes; no title over it, and no other kind.
    expect(s.shown('movie').length).toBeGreaterThan(0);
    expect(s.titles()).toEqual([]);
    expect(s.shown('live')).toEqual([]);
    s.press('back');
    expect(selected(s)).toBe('All');
    expect(s.path()).toBe('/search');
    expect(s.input().value).toBe('a');
    s.press('back');
    expect(s.path()).toBe('/home');
  });

  it('another text is entered at its first card, not at the one last focused', async () => {
    const s = await start({ mode: 'desktop' }, [1366, 768]);
    s.write('a');
    s.search.answer(found('a', { movie: cards('movie', 9) }));
    for (const key of ['down', 'down', 'right', 'right'] as const) s.press(key);
    expect(plain(document.activeElement?.textContent)).toContain('Film 3');
    // The same results: the card that was left.
    s.press('up');
    s.press('down');
    expect(plain(document.activeElement?.textContent)).toContain('Film 3');
    s.write('ab');
    s.search.answer(found('ab', { movie: cards('movie', 9) }));
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('s/row.movie');
    expect(plain(document.activeElement?.textContent)).toContain('Film 1');
  });

  it('carry the languages of all their copies, from the category and the name (05 §4.10)', async () => {
    const s = await start();
    const film = card('movie', '1', { name: 'Film 1 [VOSTFR]', langHint: ['fr'] });
    s.search.answer(found('a', { movie: [film] }));
    expect(s.shown('movie')[0]).toContain('FR');
  });

  it('say how many there are to a screen reader, once they are all there', async () => {
    const s = await start();
    s.search.answer(found('a', SOME, { busy: true }));
    const said = (): string =>
      [...s.element.querySelectorAll('[role="status"]')]
        .map((el) => plain(el.textContent))
        .join('');
    expect(said()).toBe('');
    s.search.answer(found('a', SOME));
    expect(said()).toBe('9 channels, 7 films, 2 series');
  });

  it('a film opens its page; Back finds the text, the results and the card', async () => {
    const s = await start({ mode: 'desktop' }, [1366, 768]);
    s.write('a');
    const view = found('a', SOME);
    s.search.answer(view);
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('s/row.movie');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/movie/2');
    s.press('back');
    await settle();
    s.clock.advance(0);
    await settle();
    expect(s.path()).toBe('/search');
    expect(s.search.opened).toEqual([undefined, view]);
    expect(s.input().value).toBe('a');
    expect(s.focused()).toBe('s/row.movie');
    expect(plain(document.activeElement?.textContent)).toContain('Film 2');
  });
});

describe('with several accounts (US-69; OD-24)', () => {
  const twins = [
    card('movie', '1', { title: 'Example Voyage' }),
    card('movie', '2', { title: 'Example Voyage' }, [BACKUP]),
    card('movie', '3'),
  ];
  const channel = card('live', '1', {}, [MAIN, BACKUP]);

  it('two cards of one title name their accounts; a channel says how many sources it has', async () => {
    const s = await start({ together: true });
    s.search.answer(found('a', { live: [channel], movie: twins }));
    const [first, second, third] = s.shown('movie');
    expect(first).toContain('Main');
    expect(second).toContain('Backup');
    // Alone with its title: only its accessible name says from where, not a line under it.
    expect(third).toBe('Film 3Film 3, from Main');
    expect(s.shown('live')[0]).toContain('2 sources');
  });

  it('with one account nothing names it (US-69 AC8)', async () => {
    const s = await start();
    s.search.answer(found('a', { live: [card('live', '1')], movie: twins }));
    expect(s.words()).not.toMatch(/Main|Backup|source/);
  });
});

describe('in the results’ place', () => {
  it('what to type, then why there is nothing, never while an account still answers', async () => {
    const s = await start();
    expect(s.words()).toContain('Search channels, films and series.');
    s.write('zz');
    s.search.answer(found('zz', {}, { busy: true }));
    expect(s.words()).not.toMatch(/Search channels|No matches/);
    s.search.answer(found('zz'));
    expect(s.words()).toContain('No matches for “zz”. Check the spelling, or try fewer words.');
    // A part isn't searched whole: the spelling isn't what to look at first.
    sync(() => {
      s.search.line.set({ say: 'limited' });
    });
    expect(s.words()).toContain('Search is limited right now.');
    expect(s.words()).toContain('No matches for “zz” so far.');
  });

  it('a filter that has none says so of its kind', async () => {
    const s = await start();
    s.search.answer(found('a', { live: cards('live', 1) }));
    sync(() => tab(s, 'series')?.click());
    expect(s.words()).toContain('No series matches “a”.');
  });

  it('a search that failed says why, and Try again asks the same text', async () => {
    const s = await start();
    const error: AppError = fail('PROVIDER_UNREACHABLE', 'search').error;
    s.write('a');
    s.search.answer(found('a', {}, { error }));
    expect(s.words()).toContain('Search didn’t work');
    sync(() => s.button('Try again')?.click());
    expect(s.search.submit).toHaveBeenCalledOnce();
  });
});

it('in French', async () => {
  const s = await start({ i18n: fr });
  expect(s.words()).toContain('Recherchez des chaînes, des films et des séries.');
  s.write('a');
  s.search.answer(found('a', SOME));
  expect(s.titles()).toEqual(['Chaînes · 9', 'Films · 7', 'Séries · 2']);
  expect(s.button('Tout voir (9)')).toBeDefined();
  expect(s.button('Annuler')).toBeDefined();
  s.search.answer(found('zz'));
  expect(s.words()).toContain(
    'Aucun résultat pour « zz ». Vérifiez l’orthographe, ou essayez avec moins de mots.',
  );
});
