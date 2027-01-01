// Search on the TV (UI-10; 05 §4.10, §5.4) in the real shell, focus engine and painted lists, by the
// remote's keys: its place in the top line, the field and the TV's own keyboard, the way to the results
// and back, what comes late, what stands in the results' place. The keyboard's events are made up from
// what Android's send (composition, key code 229, a Back it keeps for itself): no TV's was tried (UV-4).
// Placeholders only.
import { createInputSource } from '@salon/focus';
import type { InputAction } from '@salon/core/ports';
import { fail } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { GO_MS } from './tv-search.tsx';

let en: I18n;
let fr: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
});
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  stopSearch();
});

function start(options: Partial<SearchOptions> = {}): Promise<SearchHarness> {
  viewport(960, 540);
  return startSearch({ i18n: en, mode: 'tv', ...options });
}

const SOME = {
  live: cards('live', 9),
  movie: cards('movie', 9),
  series: cards('series', 2),
};
const FIELD = 's/field';
const isEdited = (s: SearchHarness): boolean => document.activeElement === s.input();
/** What the focused card says, its accessible name. */
const on = (): string => plain(document.activeElement?.getAttribute('aria-label'));
const press = (s: SearchHarness, ...keys: InputAction[]): void => keys.forEach((k) => s.press(k));
/** OK on the field, then the text. */
function typed(s: SearchHarness, text: string): void {
  s.press('ok');
  s.write(text);
}

describe('its place in the top line', () => {
  it('is a magnifier before Home: two presses from Home, and the pause opens it', async () => {
    const s = await start({ closed: true });
    const tabs = [...s.element.querySelectorAll('[data-focus-id^="header/tab."]')];
    expect(tabs.map((each) => each.textContent)).toEqual([
      'Search',
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Settings',
    ]);
    press(s, 'up', 'left');
    expect(s.focused()).toBe('header/tab.search');
    sync(() => s.clock.advance(400));
    await settle();
    expect(s.path()).toBe('/search');
    // The focus is still in the line, and goes to the field with Down.
    expect(s.focused()).toBe('header/tab.search');
    s.press('down');
    expect(s.focused()).toBe(FIELD);
    s.press('up');
    expect(s.focused()).toBe('header/tab.search');
  });

  it('OK on it goes into it, on the field, no keyboard yet', async () => {
    const s = await start({ closed: true });
    press(s, 'up', 'left', 'ok');
    await settle();
    expect(s.path()).toBe('/search');
    expect(s.focused()).toBe(FIELD);
    expect(isEdited(s)).toBe(false);
    expect(s.words()).toContain('Press OK to type');
  });
});

describe('the keyboard', () => {
  it('OK opens it and the results come as one types; its OK goes to the first of them', async () => {
    const s = await start();
    typed(s, 'exa');
    expect(s.search.type).toHaveBeenLastCalledWith('exa');
    s.search.answer(found('exa', SOME));
    expect(s.titles()).toEqual(['Channels9', 'Films9', 'Series2']);
    expect(isEdited(s)).toBe(true);
    s.press('ok');
    expect(s.search.submit).toHaveBeenCalledOnce();
    expect(s.focused()).toBe('s/row.live');
    expect(on()).toContain('Channel 1');
  });

  it('its OK before the answer: the focus goes as the answer comes, not to the words before', async () => {
    const s = await start();
    typed(s, 'exa');
    s.search.answer(found('exa', SOME));
    s.write('example');
    s.press('ok');
    expect(isEdited(s)).toBe(false);
    expect(s.focused()).toBe(FIELD);
    s.search.answer(found('exa', SOME, { busy: true }));
    expect(s.focused()).toBe(FIELD);
    s.search.answer(found('example', { movie: cards('movie', 3, 40) }));
    expect(s.focused()).toBe('s/row.movie');
    expect(on()).toContain('Film 40');
  });

  it.each([
    ['too late', (s: SearchHarness) => sync(() => s.clock.advance(GO_MS + 1)), FIELD],
    ['after another key', (s: SearchHarness) => s.press('up'), 'header/tab.search'],
    ['once it is edited again', (s: SearchHarness) => s.press('ok'), FIELD],
  ])('an answer that comes %s takes nothing', async (_, meanwhile, at) => {
    const s = await start();
    typed(s, 'example');
    s.press('ok');
    meanwhile(s);
    s.search.answer(found('example', SOME));
    expect(s.focused()).toBe(at);
  });

  it('Back closes it and stays on the field; Down is the first row, Back the field, then Home', async () => {
    const s = await start();
    typed(s, 'exa');
    s.search.answer(found('exa', SOME));
    s.press('back');
    expect(isEdited(s)).toBe(false);
    expect(s.focused()).toBe(FIELD);
    press(s, 'down', 'right', 'down');
    expect(s.focused()).toBe('s/row.movie');
    s.press('back');
    expect(s.focused()).toBe(FIELD);
    expect(s.input().value).toBe('exa');
    s.press('back');
    expect(s.path()).toBe('/home');
  });

  it('one that keeps Back for itself: the screen grows back, and the field is no longer edited', async () => {
    const screen = Object.assign(new EventTarget(), { height: 540 });
    vi.stubGlobal('visualViewport', screen);
    const to = (height: number): void =>
      sync(() => {
        screen.height = height;
        screen.dispatchEvent(new Event('resize'));
      });
    const s = await start();
    typed(s, 'exa');
    to(290);
    // Another of its panels, lower: it is still there.
    to(330);
    expect(isEdited(s)).toBe(true);
    to(540);
    expect(isEdited(s)).toBe(false);
    expect(s.focused()).toBe(FIELD);
    s.press('ok');
    expect(isEdited(s)).toBe(true);
    press(s, 'back', 'back');
    expect(s.path()).toBe('/home');
  });

  it('one that keeps Back and tells nothing: Down and Up leave the field all the same', async () => {
    const s = await start();
    typed(s, 'exa');
    s.search.answer(found('exa', SOME));
    s.press('down');
    expect(s.focused()).toBe('s/row.live');
    expect(isEdited(s)).toBe(false);
    press(s, 'up', 'ok', 'up');
    expect(s.focused()).toBe('header/tab.search');
    expect(isEdited(s)).toBe(false);
  });

  describe('as the browser hears it', () => {
    /** The remote's keys as the page gets them. */
    const KEYS: Readonly<Record<number, InputAction>> = { 13: 'ok', 27: 'back', 40: 'down' };
    function listen(s: SearchHarness): void {
      const input = createInputSource({
        document,
        keys: ({ keyCode }) => KEYS[keyCode],
        clock: s.clock,
        mode: 'keys',
      });
      input.subscribe((event) => s.shell.handle(event));
      stops.push(() => input.dispose());
    }
    function key(type: 'keydown' | 'keyup', keyCode: number, more: KeyboardEventInit = {}) {
      const event = new KeyboardEvent(type, {
        key: 'Unidentified',
        bubbles: true,
        cancelable: true,
        ...more,
      });
      Object.defineProperty(event, 'keyCode', { value: keyCode });
      sync(() => void document.activeElement?.dispatchEvent(event));
      return event;
    }

    it('a word composed with key code 229 is typed, and moves nothing', async () => {
      const s = await start();
      listen(s);
      key('keydown', 13, { key: 'Enter' });
      key('keyup', 13, { key: 'Enter' });
      expect(isEdited(s)).toBe(true);
      const input = s.input();
      sync(() => void input.dispatchEvent(new CompositionEvent('compositionstart')));
      for (const text of ['ف', 'في', 'فيل']) {
        expect(key('keydown', 229, { isComposing: true }).defaultPrevented).toBe(false);
        s.write(text);
        key('keyup', 229, { isComposing: true });
        s.search.answer(found(text, SOME));
        expect(isEdited(s)).toBe(true);
        expect(input.value).toBe(text);
      }
      // The word's own Enter ends the composition: it isn't the search's.
      key('keydown', 13, { key: 'Enter', isComposing: true });
      expect(isEdited(s)).toBe(true);
      sync(() => void input.dispatchEvent(new CompositionEvent('compositionend', { data: 'فيل' })));
      expect(s.search.type).toHaveBeenLastCalledWith('فيل');
      key('keydown', 13, { key: 'Enter' });
      expect(s.focused()).toBe('s/row.live');
      // Its release, on the card that has the focus now, opens nothing.
      key('keyup', 13, { key: 'Enter' });
      expect(s.deps.player.play).not.toHaveBeenCalled();
      key('keydown', 13, { key: 'Enter' });
      expect(s.deps.player.play).toHaveBeenCalledOnce();
    });

    it('a Search key that comes as 229 and sends the form goes to the first result', async () => {
      const s = await start();
      listen(s);
      typed(s, 'exa');
      s.search.answer(found('exa', SOME));
      key('keydown', 229);
      const submit = new Event('submit', { bubbles: true, cancelable: true });
      sync(() => void s.element.querySelector('form')?.dispatchEvent(submit));
      expect(submit.defaultPrevented).toBe(true);
      key('keyup', 229);
      expect(s.focused()).toBe('s/row.live');
      expect(s.deps.player.play).not.toHaveBeenCalled();
    });
  });
});

describe('the results', () => {
  it('what comes late neither takes the focus nor moves a card on screen', async () => {
    const s = await start();
    typed(s, 'exa');
    s.search.answer(found('exa', { movie: cards('movie', 4) }, { busy: true }));
    press(s, 'ok', 'right');
    expect(on()).toContain('Film 2');
    // The channels, which come first else, go under the films.
    s.search.answer(found('exa', { ...SOME, movie: cards('movie', 9) }));
    expect(s.focused()).toBe('s/row.movie');
    expect(on()).toContain('Film 2');
    expect(s.titles()).toEqual(['Films9', 'Channels9', 'Series2']);
    // The words beside the field say the card.
    expect(s.words()).toContain('Film 2');
  });

  it('late ones with the keyboard open leave it open, the best first', async () => {
    const s = await start();
    typed(s, 'exa');
    s.search.answer(found('exa', { movie: cards('movie', 4) }, { busy: true }));
    s.search.answer(found('exa', SOME));
    expect(isEdited(s)).toBe(true);
    expect(s.titles()).toEqual(['Channels9', 'Films9', 'Series2']);
  });

  it('a film opens its page; Back finds the words, the rows and the card', async () => {
    const s = await start();
    typed(s, 'exa');
    const view = found('exa', SOME);
    s.search.answer(view);
    press(s, 'ok', 'down', 'right', 'right', 'right', 'ok');
    await settle();
    expect(s.path()).toBe('/movie/4');
    s.press('back');
    await settle();
    sync(() => s.clock.advance(0));
    await settle();
    expect(s.search.opened).toEqual([undefined, view]);
    expect(s.input().value).toBe('exa');
    expect(s.focused()).toBe('s/row.movie');
    expect(on()).toContain('Film 4');
    s.press('back');
    expect(s.focused()).toBe(FIELD);
  });

  it('two films of one title name their accounts beside the field; a channel says its sources', async () => {
    const s = await start({ together: true });
    typed(s, 'exa');
    s.search.answer(
      found('exa', {
        live: [card('live', '1', {}, [MAIN, BACKUP])],
        movie: [
          card('movie', '1', { title: 'Example Voyage', year: 2001 }),
          card('movie', '2', { title: 'Example Voyage', year: 2001 }, [BACKUP]),
        ],
      }),
    );
    s.press('ok');
    expect(s.words()).toContain('2 sources');
    press(s, 'down', 'right');
    expect(s.words()).toContain('2001, Backup');
    expect(on()).toBe('Example Voyage, 2001, from Backup');
  });
});

describe('in the results’ place', () => {
  it('no result, in French, with an Arabic word; the keyboard’s OK stays on the field', async () => {
    const s = await start({ i18n: fr });
    expect(s.words()).toContain('Appuyez sur OK pour écrire');
    typed(s, 'قمر');
    s.press('ok');
    s.search.answer(found('قمر'));
    expect(s.words()).toContain('Aucun résultat pour « قمر ».');
    expect(s.focused()).toBe(FIELD);
    s.press('down');
    expect(s.focused()).toBe(FIELD);
  });

  it('without the home server, or with accounts of 22 not ready, the line says so beside the field', async () => {
    const s = await start();
    sync(() => s.search.line.set({ say: 'limited' }));
    expect(s.words()).toContain('Search is limited right now.');
    sync(() => s.search.line.set({ say: 'limited-for', count: 7 }));
    expect(s.words()).toContain('In 7 of your accounts, only categories');
    // On a result its words are there instead; back on the field, the line again.
    typed(s, 'exa');
    s.search.answer(found('exa', SOME));
    s.press('ok');
    expect(s.words()).not.toContain('In 7 of your accounts');
    s.press('back');
    expect(s.words()).toContain('In 7 of your accounts');
  });

  it('a search that failed offers to try again, and the focus isn’t lost with the panel', async () => {
    const s = await start();
    typed(s, 'exa');
    const { error } = fail('PROVIDER_UNREACHABLE', 'search');
    s.search.answer(found('exa', {}, { error }));
    s.press('back');
    s.press('down');
    expect(document.activeElement?.textContent).toBe('Try again');
    s.press('ok');
    expect(s.search.submit).toHaveBeenCalledOnce();
    s.search.answer(found('exa', {}, { busy: true }));
    expect(s.focused()).toBe(FIELD);
    s.search.answer(found('exa', SOME));
    s.press('down');
    expect(s.focused()).toBe('s/row.live');
  });

  it('the Android app without a home server: what one would add, and the way to its address (AND-03)', async () => {
    const s = await start({ server: '/settings/server' });
    expect(s.words()).toContain('With a home server, everything');
    s.press('down');
    expect(document.activeElement?.textContent).toBe('Type the server’s address');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/settings/server');
    stopSearch();

    const other = await start({ server: '/settings/server' });
    typed(other, 'zz');
    other.search.answer(found('zz', {}, { busy: true }));
    expect(other.words()).not.toContain('With a home server, everything');
    other.search.answer(found('zz'));
    expect(other.words()).toContain('No matches for “zz”');
    expect(other.words()).toContain('With a home server, everything');
  });
});
