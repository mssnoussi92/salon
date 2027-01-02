// A film, an episode, a failure and the ends on the TV, the phone, the Fold and the laptop, in a real Chromium with
// the real stylesheets (UI-18; 05 §4.11.1, §4.11.4, §4.14): every key whole and its words uncut, in English
// and French, with one account and with three; the table's box the same from a film's start to its play; a
// failure of a channel, a film and an episode with its words, its keys and its focus; the end of a film with
// three keys; on the TV one line of keys, Audio and what follows at the same places through a failure, and nothing
// cast over the picture; the Fold's first touch on a dimmed page. Placeholders only.
import {
  lineOf,
  listWith,
  type AccountView,
  type CatalogueService,
  type OtherSourcesState,
  type SourceCandidate,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  type AccountId,
  type Episode,
  type ItemSummary,
  type SeriesDetail,
} from '@salon/core/domain';
import { writable, type PlayContext, type PlaybackTracks, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { labelFor } from '../errors/test-support.ts';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import seekBar from '../../components/seek-bar.module.css';
import filmTable from './film-table.module.css';
import styles from './player.module.css';
import { DIM_AFTER_MS } from './table-layout.ts';
import {
  contextOf,
  FILM,
  filmContextOf,
  filmList,
  haltOf,
  liveChannels,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
} from './test-support.tsx';

beforeAll(async () => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it, with the app's font.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
  document.documentElement.removeAttribute('data-effects');
});

const TV = [
  ['tv', 1920, 1080],
  ['tv', 1280, 720],
  ['tv', 960, 540],
] as const;
const OTHERS = [
  ['touch', 344, 882],
  ['touch', 412, 915],
  ['touch', 882, 344],
  ['touch', 884, 1104],
  ['touch', 1104, 884],
  ['desktop', 1366, 768],
] as const;
const SCREENS = [...OTHERS, ...TV] as const;
const LOCALES = ['en-GB', 'fr-FR'] as const;
type Locale = (typeof LOCALES)[number];
const WORDS = { 'en-GB': playerEn, 'fr-FR': playerFr } as const;

/** Two sounds and one subtitle track. */
const TRACKS: PlaybackTracks = {
  audio: [
    { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
    { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
  ],
  text: [{ id: 'text-0', kind: 'text', lang: 'ar' }],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

const SERIES: ItemSummary = {
  kind: 'series',
  id: '700',
  name: 'Example Series With A Very Long Name Indeed',
  title: 'Example Series With A Very Long Name Indeed',
  categoryIds: ['300'],
};
const EPISODES = Array.from({ length: 8 }, (_, i): Episode => ({
  id: `71${String(i + 1)}`,
  seriesId: SERIES.id,
  season: 1,
  number: i + 1,
  container: 'mkv',
}));
const DETAIL: SeriesDetail = {
  id: SERIES.id,
  seasons: [{ number: 1 }],
  episodes: EPISODES,
  fetchedAt: 1,
};
const catalogue = {
  seriesDetail: () =>
    Promise.resolve({ data: DETAIL, fetchedAt: 1, stale: false, origin: 'cache' as const }),
  categories: () =>
    Promise.resolve({ data: [], fetchedAt: 1, stale: false, origin: 'cache' as const }),
  onRevalidated: () => () => undefined,
} as unknown as CatalogueService;

const NAMES = ['Example Account', 'Backup', 'The summer house'] as const;
/** They differ at their end only: a name that is cut there says nothing. */
const ALIKE = ['Example Account 1', 'Example Account 2', 'Example Account 3', 'Example Account 4'];
const idOf = (i: number): AccountId =>
  i === 0 ? contextOf(FILM).accountId : accountIdFromBytes(new Array<number>(16).fill(7 + i));
const view = (nickname: string, i: number): AccountView => ({
  id: idOf(i),
  sourceType: 'xtream',
  nickname,
  maskedHost: 'http://pro•••:8080',
  order: i + 1,
  isActive: i === 0,
  status: { state: 'active', checkedAt: 0 },
  countdown: { band: 'never', minutesLeft: null },
  checkError: null,
  checking: false,
});

type What = 'live' | 'film' | 'episode';
const CONTEXTS: Readonly<Record<What, () => PlayContext>> = {
  live: () => zapContextOf(liveChannels(6), 3),
  film: () =>
    filmContextOf(
      filmList(4).map((film) => ({
        ...film,
        title: `${film.title}, a title too long for its line`,
      })),
      1,
    ),
  episode: () => ({
    ...contextOf(episodeItem(SERIES, EPISODES[3] as Episode)),
    seriesId: SERIES.id,
  }),
};

type Policy = ReturnType<typeof writable<OtherSourcesState>>;

/** `what` starts on `mode`'s screen; with three accounts, the policy's state is the test's to write. */
async function open(
  what: What,
  mode: UiMode,
  size: readonly [number, number],
  locale: Locale,
  names: readonly string[] | 1 | 3 = 3,
): Promise<{ p: Player; ctx: PlayContext; policy: Policy }> {
  await browser.viewport(size[0], size[1]);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  // As the TV has it (05 §2.7): no shadow is cast.
  if (mode === 'tv') document.documentElement.setAttribute('data-effects', 'low');
  const policy = writable<OtherSourcesState>({ s: 'idle' });
  const p = await startPlayer({
    uiMode: mode,
    locale,
    services: { catalogue },
    sources: () => ({
      state: policy,
      notice: writable(null),
      accounts: writable((typeof names === 'number' ? NAMES.slice(0, names) : names).map(view)),
      lineOf,
      listWith,
      list: () => null,
      choose: () => Promise.resolve(),
      retryOrigin: () => Promise.resolve(),
      leave: () => undefined,
      nextElsewhere: () => Promise.resolve(null),
    }),
  });
  const ctx = CONTEXTS[what]();
  await p.openContext(ctx);
  await atRest();
  return { p, ctx, policy };
}

/** It plays, more than an hour in: its longest times. */
async function play(p: Player): Promise<void> {
  p.act(() => {
    p.playback.tracks.set(TRACKS);
    p.playback.position.set({ current: 4000, duration: 8000 });
    p.playback.playing();
  });
  if (!p.shown()) p.act(() => p.picture().click());
  await atRest();
}

const FAILED = appError('STREAM_FAILED', 'play');
async function fail(scene: Awaited<ReturnType<typeof open>>, tried: readonly number[] = []) {
  const { p, ctx, policy } = scene;
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error: FAILED, external: [] }));
  if (tried.length > 0) {
    const failure = { ctx, error: FAILED, external: [] };
    p.act(() => policy.set({ s: 'none', failure, tried: tried.map(idOf) }));
  }
  await atRest();
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();
const part = (p: Player, name: string): HTMLElement => {
  const found = p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
};

/** What is wrong with the keys on screen: outside the window, too small, a word cut, two of them one over the other. */
function faults(p: Player): string[] {
  const keys = [...p.host.querySelectorAll('button')].filter(
    (key) =>
      key !== p.picture() &&
      box(key).width > 0 &&
      key.closest('[data-guide], ul, [role="list"]') === null,
  );
  const wrong: string[] = [];
  const least = p.picture().ownerDocument.documentElement.dataset['ui'] === 'touch' ? 43.5 : 39.5;
  const all = keys.map((key) => ({
    name: key.getAttribute('aria-label') ?? key.textContent ?? '',
    key,
    at: box(key),
  }));
  for (const [i, { name, key, at }] of all.entries()) {
    const outside =
      at.left < -0.5 || at.right > window.innerWidth + 0.5 || at.bottom > window.innerHeight + 0.5;
    if (outside) wrong.push(`${name} is out of the window`);
    if (at.width < least || at.height < least)
      wrong.push(`${name} is ${String(at.width)}×${String(at.height)}`);
    // The value of a key (the sound's name) and the last channel's name may be cut, never its word.
    const last = key.dataset['focusId']?.endsWith('last-channel') === true;
    for (const word of last ? [] : key.querySelectorAll('span')) {
      if (word.scrollWidth > word.clientWidth && word.clientWidth > 1)
        wrong.push(
          `${name}: its word is cut, ${String(word.scrollWidth)} in ${String(word.clientWidth)}`,
        );
      // Letters may reach a pixel or two over their line; a line that is cut is 20 px.
      if (word.scrollHeight > word.clientHeight + 8 && word.clientHeight > 1)
        wrong.push(`${name}: a line of its words is cut`);
    }
    for (const other of all.slice(i + 1)) {
      const apart =
        other.at.left >= at.right - 0.5 ||
        other.at.right <= at.left + 0.5 ||
        other.at.top >= at.bottom - 0.5 ||
        other.at.bottom <= at.top + 0.5;
      if (!apart) wrong.push(`${name} is over ${other.name}`);
    }
  }
  return wrong;
}

describe('a film and an episode: every key whole, the words over them', () => {
  for (const [mode, width, height] of SCREENS) {
    for (const locale of LOCALES) {
      it.each([
        ['film', 1],
        ['film', 3],
        ['episode', 3],
      ] as const)(
        `${mode} ${String(width)}×${String(height)}, ${locale}: %s, %i saved`,
        async (what, accounts) => {
          const { p } = await open(what, mode, [width, height], locale, accounts);
          await play(p);
          expect(faults(p)).toEqual([]);
          expect(p.slider()).not.toBeNull();
          // Previous, Next and Full screen share the upright line: their names say the film.
          const film = height > width ? 'player.table.film.next.short' : 'player.table.film.next';
          const onward = what === 'film' ? film : 'player.next';
          expect(part(p, 'slot').textContent).toContain(WORDS[locale][onward]);
          // Episodes beside Next episode (US-34b), but on the upright Fold, whose second page lists them.
          const words = [...part(p, 'slot').querySelectorAll('button')].map(
            (key) => key.textContent,
          );
          expect(words.includes(WORDS[locale]['player.table.episodes'])).toBe(
            what === 'episode' && width !== 884,
          );
          // The account, whole, when there are several.
          const named = [...p.host.querySelectorAll('bdi')].find(
            (each) => each.textContent === NAMES[0],
          );
          expect(named !== undefined).toBe(accounts > 1);
          const end = named === undefined ? 0 : box(named).right;
          expect(end).toBeLessThanOrEqual(box(part(p, 'slot')).right);
          expect(named?.scrollWidth ?? 0).toBeLessThanOrEqual((named?.clientWidth ?? 0) + 1);
        },
      );
    }
  }
});

describe('one table from the start of a film to its play', () => {
  for (const [mode, width, height] of SCREENS) {
    it.each(['film', 'episode'] as const)(
      `${mode} ${String(width)}×${String(height)}: %s`,
      async (what) => {
        const { p, ctx } = await open(what, mode, [width, height], 'fr-FR');
        const places = () => {
          const { top, bottom, left, right } = box(part(p, 'slot'));
          const title = p.host.querySelector('h1');
          return [top, bottom, left, right, title === null ? 0 : box(title).top].map(Math.round);
        };
        if (!p.shown()) p.act(() => p.picture().click());
        await atRest();
        const starting = places();
        await play(p);
        expect(places()).toEqual(starting);
        p.act(() => p.playback.playing({ paused: true }));
        await atRest();
        expect(places()).toEqual(starting);
        /** −10 s, play or pause, +10 s: those there are, and where the middle one is. */
        const keys = () => {
          const all = ['player.back10', 'player.play', 'player.pause', 'player.forward10'] as const;
          const there = all.filter((id) => p.host.querySelector(`[aria-label="${playerFr[id]}"]`));
          const middle = p.host.querySelector(
            `[aria-label="${playerFr['player.play']}"], [aria-label="${playerFr['player.pause']}"]`,
          );
          return { there, at: middle === null ? null : Math.round(box(middle).left) };
        };
        const paused = keys();
        p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
        await atRest();
        expect(places()).toEqual(starting);
        // Play alone stays, at its place, and says what was pressed (AND-04). The TV has none (J7).
        expect(paused.there).toHaveLength(mode === 'tv' ? 0 : 3);
        expect(keys()).toEqual({ there: mode === 'tv' ? [] : ['player.play'], at: paused.at });
        p.act(() =>
          p.host.querySelector<HTMLElement>(`[aria-label="${playerFr['player.play']}"]`)?.click(),
        );
        expect(keys()).toEqual({ there: mode === 'tv' ? [] : ['player.pause'], at: paused.at });
        await atRest();
        expect(places()).toEqual(starting);
      },
    );
  }
});

describe('a failure, in words and in keys (05 §4.14)', () => {
  /** The words on the wall, on touch: whole, above the table. */
  function expectSaid(p: Player, mode: UiMode): void {
    if (mode !== 'touch') return;
    const title = p.host.querySelector('h1');
    if (title === null) throw new Error('no title');
    const words = title.parentElement as HTMLElement;
    const wall = words.parentElement as HTMLElement;
    expect(wall.scrollHeight).toBeLessThanOrEqual(wall.clientHeight + 1);
    for (const each of words.children) {
      if (each.tagName === 'SPAN') continue;
      expect(box(each).top).toBeGreaterThanOrEqual(-0.5);
      expect(box(each).bottom).toBeLessThanOrEqual(box(part(p, 'slot')).top + 0.5);
      expect(each.scrollWidth).toBeLessThanOrEqual(each.clientWidth + 1);
    }
  }

  for (const [mode, width, height] of SCREENS) {
    for (const what of ['live', 'film', 'episode'] as const) {
      it(`${mode} ${String(width)}×${String(height)}: ${what}, one account; then three, none of which plays it`, async () => {
        const alone = await open(what, mode, [width, height], 'fr-FR', 1);
        await play(alone.p);
        await fail(alone);
        const retry = labelFor('retry', 'fr');
        expect(alone.p.focused()).toBe('retry');
        expect(haltOf(alone.p)?.keys[0]).toBe(retry);
        {
          const w = faults(alone.p).join('; ');
          if (w) throw new Error(w);
        }
        expectSaid(alone.p, mode);
        stopPlayers();

        const three = await open(what, mode, [width, height], 'fr-FR');
        await play(three.p);
        await fail(three, [1, 2]);
        expect(haltOf(three.p)?.keys.slice(0, 2)).toEqual([
          playerFr['player.sources.choose'],
          retry,
        ]);
        // No source is left: the focus is on Try again.
        expect(three.p.focused()).toBe('retry');
        for (const name of NAMES) expect(three.p.text()).toContain(name);
        {
          const w = faults(three.p).join('; ');
          if (w) throw new Error(w);
        }
        expectSaid(three.p, mode);
      });
    }
  }
});

describe('the offers of "Ask me" (05 §4.11.7): which account each one plays from can be read', () => {
  /** Account `i`'s copy; `differs`: with the longest note, "Other language version". */
  const copyOf = (i: number, level: SourceCandidate['level'] = 'exact'): SourceCandidate => {
    const item = { ...FILM, id: `${FILM.id}-${String(i)}` };
    const { itemKey } = contextOf(item);
    return { accountId: idOf(i), item, itemKey, level, langHint: [] };
  };
  const keys = (p: Player): HTMLElement[] => [
    ...p.host.querySelectorAll<HTMLElement>('[data-focus-id*="offer-"]'),
  ];
  for (const [mode, width, height] of [...OTHERS, ['touch', 915, 412] as const]) {
    for (const locale of LOCALES) {
      it.each([
        ['sure', 'exact', 1],
        ['not sure', 'differs', 1],
        // Of the failed copy's own account: "Play another version".
        ['another version first', 'differs', 0],
      ] as const)(
        `${mode} ${String(width)}×${String(height)}, ${locale}: one, two, three, %s`,
        async (_, level, first) => {
          const scene = await open('film', mode, [width, height], locale, ALIKE);
          const { p, ctx, policy } = scene;
          await play(p);
          await fail(scene);
          const failure = { ctx, error: FAILED, external: [] };
          const offers = [0, 1, 2].map((i) => copyOf(first + i, level));
          let before: DOMRect[] = [];
          for (const count of [1, 2, 3]) {
            const some = offers.slice(0, count);
            p.act(() =>
              policy.set({
                s: 'offers',
                failure,
                offers: some,
                ...(count < 3 && { looking: true }),
              }),
            );
            await atRest();
            const shown = keys(p);
            expect(shown).toHaveLength(count);
            expect(faults(p)).toEqual([]);
            for (const [i, key] of shown.entries()) {
              const name = ALIKE[first + i] ?? '';
              const own = first + i === 0;
              expect(key.textContent).toContain(own ? '' : name);
              expect(key.getAttribute('aria-label')).toContain(
                own
                  ? WORDS[locale]['player.sources.version']
                  : WORDS[locale]['player.sources.offer'](name),
              );
            }
            // One that comes moves none of those there.
            const now = shown.map(box);
            expect(now.slice(0, before.length)).toEqual(before);
            before = now;
          }
        },
      );
    }
  }
});

describe('the ends (05 §4.11.2)', () => {
  for (const [mode, width, height] of SCREENS) {
    for (const locale of LOCALES) {
      it(`${mode} ${String(width)}×${String(height)}, ${locale}: a film's, three keys, the next one first`, async () => {
        const { p } = await open('film', mode, [width, height], locale);
        await play(p);
        p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
        p.act(() => p.playback.state.set({ s: 'idle' }));
        await atRest();
        const words = WORDS[locale];
        expect(haltOf(p)?.keys).toEqual([
          words['player.card.film'],
          words['player.again'],
          words['player.back'],
        ]);
        expect(p.focused()).toBe('card-play');
        expect(faults(p)).toEqual([]);
      });
    }
  }
});

/** Where the digits of a line stand, from their top to their foot: its box has air over and under them. */
function digitsOf(line: Element): { readonly top: number; readonly foot: number } {
  const style = getComputedStyle(line);
  const pen = document.createElement('canvas').getContext('2d');
  if (pen === null) throw new Error('no canvas');
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const size = pen.measureText('0123456789');
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = size;
  const at = line.getBoundingClientRect();
  const foot = at.top + (at.height - up - down) / 2 + up;
  return { top: foot - size.actualBoundingBoxAscent, foot };
}

describe('the TV: one line of keys at the table’s foot, in French', () => {
  for (const [mode, width, height] of TV) {
    it.each(['live', 'film', 'episode'] as const)(
      `${String(width)}×${String(height)}, %s: playing, then failed on four accounts`,
      async (what) => {
        const scene = await open(what, mode, [width, height], 'fr-FR', ALIKE);
        const { p } = scene;
        await play(p);
        const table = part(p, 'slot');
        const playing = box(table);
        const keysNow = (): DOMRect[] =>
          [...table.querySelectorAll('button')].map(box).filter((key) => key.width > 0);
        const oneLine = (): void => {
          const keys = keysNow();
          expect(keys.length).toBeGreaterThan(1);
          for (const key of keys) {
            expect(key.top).toBeCloseTo(keys[0]?.top ?? -1, 0);
            // Inside the safe area.
            expect(key.right).toBeLessThanOrEqual(width * 0.96);
            expect(key.bottom).toBeLessThanOrEqual(height * 0.98);
          }
        };
        if (what !== 'live') oneLine();
        // The time over the focused seek bar covers none of the words, on the table's edge (05 §4.11.1).
        const label = p.slider()?.querySelector(`.${seekBar['time'] ?? 'none'}`);
        expect(label === null || label === undefined).toBe(what === 'live');
        for (const at of what === 'live' ? [] : [0, 4000, 8000]) {
          p.act(() => p.playback.position.set({ current: at, duration: 8000 }));
          await atRest();
          const time = box(label as Element);
          expect(getComputedStyle(label as Element).opacity).toBe('1');
          expect(time.top).toBeLessThan(playing.top);
          expect(time.bottom).toBeGreaterThan(playing.top);
          for (const words of table.querySelectorAll('h1, h1 ~ p')) {
            expect(time.bottom).toBeLessThanOrEqual(box(words).top + 0.5);
          }
          // The grown dot, its gap and its frame (shadows) stand clear of the times under the bar.
          const dot = p.slider()?.querySelector(`.${seekBar['thumb'] ?? 'none'}`) as Element;
          const rings = [...getComputedStyle(dot).boxShadow.matchAll(/([\d.]+)px(?=,|$)/g)];
          const frame = Math.max(...rings.map((ring) => Number(ring[1])));
          expect(frame).toBeGreaterThan(0);
          const under = [...table.querySelectorAll(`.${filmTable['time'] ?? 'none'}`)].filter(
            (each) => box(each).top > time.bottom,
          );
          expect(under).toHaveLength(2);
          const ring = 11 * (width / 1920);
          const keysTop = Math.min(
            ...keysNow()
              .map((key) => key.top)
              .filter((top) => top > time.bottom),
          );
          // Half a pixel: 1280 has the letters' measures rounded.
          for (const each of under) {
            const { top, foot } = digitsOf(each);
            expect(box(dot).bottom + frame * 1.5).toBeLessThanOrEqual(top + 0.5);
            // Nor does the ring of a key in the focus, 11 around it, reach them.
            expect(foot).toBeLessThanOrEqual(keysTop - ring + 0.5);
          }
          // Nothing around it cuts it.
          const cuts: Element[] = [];
          for (let up = label?.parentElement; up && up !== document.body; up = up.parentElement) {
            if (box(up).top > time.top && getComputedStyle(up).overflow !== 'visible')
              cuts.push(up);
          }
          expect(cuts).toEqual([]);
        }
        for (const each of [table, ...table.querySelectorAll('*')]) {
          const style = getComputedStyle(each);
          expect(style.filter).toBe('none');
          expect(style.boxShadow.includes('inset') ? 'none' : style.boxShadow).toMatch(
            /^none$|0px 0px 0px/,
          );
        }
        expect(playing.top).toBeGreaterThan(height * 0.6);
        await fail(scene, [1, 2, 3]);
        oneLine();
        // A film's keys have room: ⋯ says its word too (the ring that waits around it isn't a longer line).
        const more = keysNow().pop();
        const wide = (more?.width ?? 0) > (more?.height ?? 0) * 1.3;
        expect(what === 'live' || wide).toBe(true);
        // What happened stands over the keys, whole, every account by its name.
        const top = Math.min(...keysNow().map((key) => key.top));
        const stops = [...table.querySelectorAll('li')];
        expect(stops).toHaveLength(4);
        for (const stop of stops) {
          expect(box(stop).bottom).toBeLessThanOrEqual(top + 0.5);
          expect(box(stop).right).toBeLessThanOrEqual(width);
          const name = stop.querySelector('bdi');
          expect(name?.scrollWidth).toBeLessThanOrEqual((name?.clientWidth ?? 0) + 1);
        }
      },
    );
  }
});

describe('the sound’s name on its key (AND-05b)', () => {
  it.each([...TV, ['desktop', 1366, 768] as const])(
    '%s %i×%i: an Arabic one stands as far from the word as a French one',
    async (mode, width, height) => {
      const { p } = await open('film', mode, [width, height], 'en-GB');
      await play(p);
      const gap = async (trackLang: 'fr' | 'ar'): Promise<number> => {
        const track = { id: 'a0', kind: 'audio', lang: trackLang, trackLang } as const;
        const other = { id: 'a1', kind: 'audio', lang: 'en', trackLang: 'en' } as const;
        p.act(() => p.playback.tracks.set({ ...TRACKS, audio: [track, other], audioId: 'a0' }));
        await atRest();
        const name = trackLang === 'fr' ? 'Français' : 'العربية';
        const value = [...p.host.querySelectorAll('bdi')].find((bdi) => bdi.textContent === name);
        const word = value?.closest('button')?.querySelector(':scope > span');
        return box(value as Element).left - box(word as Element).right;
      };
      const french = await gap('fr');
      expect(french).toBeGreaterThan(3);
      expect(await gap('ar')).toBeCloseTo(french, 0);
    },
  );
});

describe('the upright Fold with an episode (J17)', () => {
  it('the first touch on a dimmed page lights it and plays nothing; the next one plays', async () => {
    const { p } = await open('episode', 'touch', [884, 1104], 'en-GB');
    await play(p);
    const opacity = (): number => Number(getComputedStyle(part(p, 'slot')).opacity);
    p.clock.advance(DIM_AFTER_MS);
    await atRest();
    expect(opacity()).toBeCloseTo(0.75, 2);
    p.playback.play.mockClear();
    const touch = async (): Promise<void> => {
      const rows = [...p.host.querySelectorAll<HTMLElement>('[data-focus-index]')];
      const row = rows.find((each) => each.textContent?.includes('6'));
      if (row === undefined) throw new Error('no episode 6');
      const init = { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true };
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        p.act(() => row.dispatchEvent(new PointerEvent(type, init)));
      }
      await atRest();
    };
    await touch();
    expect(opacity()).toBe(1);
    expect(p.playback.play).not.toHaveBeenCalled();
    await touch();
    expect(p.playback.last().item.id).toBe('716');
  });
});
