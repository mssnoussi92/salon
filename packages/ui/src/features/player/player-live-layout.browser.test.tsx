// A live channel's controls on the phone and the tablet in a real Chromium with the real
// stylesheets (BUG-PLY-14; the live table since UI-18). The table's keys: the rocker, List, Back to
// the last channel and Full screen whole, on screen, a finger's size and apart, at the Fold 4's widths
// and a phone's, in English and French. The account that plays, with two or more saved accounts, never
// cut: the channel's name is. The table keeps its box, its keys and its words' places as a channel
// starts, and the Staging badge lies on nothing (CHORE-PLAYER-15).
// TV keeps its one line and Last channel's word. happy-dom lays nothing out:
// player-last, player-banner and player-sources.test.tsx check the behaviour. Placeholders only.
import { lineOf, listWith, type AccountView } from '@salon/core/app';
import { accountIdFromBytes, appError, type AccountId } from '@salon/core/domain';
import { writable, type PlaybackTracks, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { shellFr } from '../../shell/messages.fr.ts';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { fakeCatalogue } from '../live/test-support.tsx';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  contextOf,
  FILM,
  filmContextOf,
  filmList,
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
});

/** The Fold 4 folded (upright, sideways) and unfolded, and other phones and tablets. */
const TOUCH = [
  [344, 882],
  [360, 780],
  [412, 915],
  [700, 900],
  [882, 344],
  [884, 1104],
] as const;
const LOCALES = ['en-GB', 'fr-FR'] as const;
type Locale = (typeof LOCALES)[number];
const WORDS = { 'en-GB': playerEn, 'fr-FR': playerFr } as const;

const LONG = 'FR: Example Monde Long Channel Name UHD 4K';
const ACCOUNT = 'Example Account';

/** A stream with every menu: two sounds and subtitles, which the phone has in its top bar. */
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

function view(id: AccountId, order: number, nickname: string): AccountView {
  return {
    id,
    sourceType: 'xtream',
    nickname,
    maskedHost: 'http://pro•••:8080',
    order,
    isActive: order === 1,
    status: { state: 'active', checkedAt: 0 },
    countdown: { band: 'never', minutesLeft: null },
    checkError: null,
    checking: false,
  };
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(p: Player, name: string): HTMLElement {
  const found = p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

/** The player with a catalogue (the List button); `accounts`: the nicknames, one or more. */
async function start(
  mode: UiMode,
  [width, height]: readonly [number, number],
  locale: Locale,
  accounts: readonly string[] = [ACCOUNT, 'Backup'],
  staging = false,
): Promise<Player> {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const views = accounts.map((name, i) =>
    view(
      i === 0 ? contextOf(FILM).accountId : accountIdFromBytes(new Array<number>(16).fill(7 + i)),
      i + 1,
      name,
    ),
  );
  return startPlayer({
    uiMode: mode,
    locale,
    staging,
    services: { catalogue: fakeCatalogue() },
    sources: () => ({
      state: writable({ s: 'idle' }),
      notice: writable(null),
      accounts: writable(views),
      lineOf,
      listWith,
      list: () => null,
      choose: () => Promise.resolve(),
      retryOrigin: () => Promise.resolve(),
      leave: () => undefined,
      nextElsewhere: () => Promise.resolve(null),
    }),
  });
}

/** A channel playing from its list, the controls and the banner up; `last`: after a zap. */
async function live(p: Player, last = true, title = LONG): Promise<void> {
  const channels = liveChannels(6).map((item) => ({ ...item, title }));
  await p.openContext(zapContextOf(channels, 3));
  p.act(() => p.playback.playing());
  if (last) {
    p.act(() => p.playback.zap(1));
    p.clock.advance(400);
    p.act(() => p.playback.playing());
  }
  p.act(() => p.playback.tracks.set(TRACKS));
  if (!p.shown()) p.act(() => p.picture().click());
  await atRest();
}

/** Each key of the table whole on screen, at least 44 px each way (05 §5.8), its words uncut; apart. */
function expectWhole(p: Player, names: readonly string[]): void {
  const buttons = [...part(p, 'liveRow').querySelectorAll('button')];
  const label = (button: Element): string => button.getAttribute('aria-label') ?? '';
  expect(buttons.map(label).sort()).toEqual([...names].sort());
  const boxes = buttons.map(box);
  for (const [i, one] of boxes.entries()) {
    expect(one.left).toBeGreaterThanOrEqual(-0.5);
    expect(one.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
    expect(one.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
    expect(one.width).toBeGreaterThanOrEqual(44);
    expect(one.height).toBeGreaterThanOrEqual(44);
    for (const next of boxes.slice(i + 1)) {
      const beside = next.left >= one.right - 0.5 || next.right <= one.left + 0.5;
      const under = next.top >= one.bottom - 0.5 || next.bottom <= one.top + 0.5;
      expect(beside || under).toBe(true);
    }
  }
  // Only the last channel's name may be cut, never a key's word nor the plate.
  for (const button of buttons) {
    const last = button.dataset['focusId']?.endsWith('last-channel') === true;
    if (last) {
      const plate = button.querySelector('span');
      if (plate === null) throw new Error('no plate');
      expect(box(plate).width).toBeGreaterThanOrEqual(43);
      continue;
    }
    for (const word of button.querySelectorAll('span')) {
      expect(word.scrollWidth).toBeLessThanOrEqual(word.clientWidth);
    }
  }
}

/** The upright Fold has the list beside its keys, always: no List key (J17). */
const listed = ([width, height]: readonly [number, number]): boolean =>
  width >= 744 && height > width;

const keyNames = (size: readonly [number, number], locale: Locale, last: boolean): string[] => [
  WORDS[locale]['player.channel.up'],
  WORDS[locale]['player.channel.down'],
  ...(listed(size) ? [] : [WORDS[locale]['player.guide.open']]),
  ...(last ? [WORDS[locale]['player.table.back.to'](LONG)] : []),
  WORDS[locale]['player.fullscreen'],
];

/** Last channel's word is drawn beside its icon (TV). */
const lastWord = (p: Player): boolean => box(part(p, 'pillWord')).width > 0;

describe('the live table’s keys on touch: every one whole', () => {
  for (const size of TOUCH) {
    for (const locale of LOCALES) {
      it(`${size.join('×')}, ${locale}: with Last channel, and without`, async () => {
        const p = await start('touch', size, locale);
        await live(p, false);
        expectWhole(p, keyNames(size, locale, false));
        p.act(() => p.playback.zap(1));
        p.clock.advance(400);
        p.act(() => p.playback.playing());
        await atRest();
        expectWhole(p, keyNames(size, locale, true));
        // Audio, Subtitles and ⋯ More are in the top bar, whole too.
        for (const button of part(p, 'top').querySelectorAll('button')) {
          expect(box(button).left).toBeGreaterThanOrEqual(-0.5);
          expect(box(button).right).toBeLessThanOrEqual(window.innerWidth + 0.5);
        }
      });
    }
  }

  it('412×915, fr-FR: under a failure’s panel and a stopped channel’s too', async () => {
    const p = await start('touch', [412, 915], 'fr-FR');
    await live(p);
    const state = p.playback.state.get();
    if (state.s !== 'playing') throw new Error('not playing');
    const error = appError('STREAM_FAILED', 'play');
    p.act(() => p.playback.state.set({ s: 'failed', ctx: state.ctx, error, external: [] }));
    await atRest();
    expectWhole(p, keyNames([412, 915], 'fr-FR', true));
    p.act(() => void p.playback.stop('external'));
    await atRest();
    expectWhole(p, keyNames([412, 915], 'fr-FR', true));
  });
});

/** The account's name after `host`'s name: drawn whole, inside `host`. */
function expectAccountWhole(host: HTMLElement, account: string): DOMRect {
  const line = [...host.querySelectorAll('bdi')].find((found) => found.textContent === account);
  const source = line?.parentElement;
  if (line === undefined || source == null) throw new Error(`no ${account}`);
  expect(source.scrollWidth).toBeLessThanOrEqual(source.clientWidth);
  expect(box(line).left).toBeGreaterThanOrEqual(box(host).left - 0.5);
  expect(box(line).right).toBeLessThanOrEqual(box(host).right + 0.5);
  return box(line);
}

const cut = (element: HTMLElement): boolean => element.scrollWidth > element.clientWidth;

describe('the account that plays, with two or more saved accounts', () => {
  for (const size of TOUCH) {
    for (const locale of LOCALES) {
      it(`touch ${size.join('×')}, ${locale}: whole in the table, the name gives way`, async () => {
        const p = await start('touch', size, locale);
        await live(p);
        const title = part(p, 'title');
        const account = expectAccountWhole(title, ACCOUNT);
        const name = part(p, 'name');
        const phone = size[0] < 744 && size[1] > size[0];
        // On the upright phone, a narrow tablet too, a line of its own under the name; else beside it.
        expect(account.top >= box(name).bottom - 0.5).toBe(phone);
        // Enough of the name is left to know the channel by: five times the font's size.
        const em = Number.parseFloat(getComputedStyle(name).fontSize);
        expect(box(name).width).toBeGreaterThanOrEqual(5 * em);
        // Over the keys, inside the table.
        const table = box(part(p, 'slot'));
        expect(box(title).top).toBeGreaterThanOrEqual(table.top);
        expect(box(title).bottom).toBeLessThanOrEqual(box(part(p, 'liveRow')).top + 0.5);
      });
    }
  }

  for (const size of [TOUCH[0], TOUCH[2]]) {
    it(`touch ${size.join('×')}, fr-FR: the chip clear of the table and of the keys at the top`, async () => {
      const p = await start('touch', size, 'fr-FR');
      await live(p);
      // The sound prompt, in the state chip.
      p.act(() => p.playback.playing({ muted: true }));
      await atRest();
      const chip = box(part(p, 'status'));
      expect(chip.top).toBeGreaterThanOrEqual(box(part(p, 'top')).bottom - 0.5);
      expect(chip.bottom).toBeLessThanOrEqual(box(part(p, 'slot')).top);
    });

    it(`touch ${size.join('×')}, fr-FR: a film’s title too`, async () => {
      const p = await start('touch', size, 'fr-FR');
      const films = filmList(3).map((film) => ({ ...film, title: `${film.title} ${LONG}` }));
      await p.openContext(filmContextOf(films, 1));
      p.act(() => {
        p.playback.tracks.set(TRACKS);
        p.playback.position.set({ current: 600, duration: 6000 });
        p.playback.playing();
      });
      await atRest();
      expectAccountWhole(part(p, 'slot'), ACCOUNT);
      const name = p.host.querySelector<HTMLElement>('h1 > *');
      expect(name !== null && cut(name)).toBe(true);
    });
  }

  it('touch 412×915: one saved account, one line in the title and no account', async () => {
    const p = await start('touch', [412, 915], 'fr-FR', [ACCOUNT]);
    await live(p);
    expect(p.text()).not.toContain(ACCOUNT);
    const title = part(p, 'title');
    expect(box(title).height).toBeLessThanOrEqual(
      Number.parseFloat(getComputedStyle(title).lineHeight) + 0.5,
    );
  });
});

describe('the table while a channel starts (CHORE-PLAYER-15; UI-18)', () => {
  const OLD = 'A long account name of the whole house';
  for (const size of TOUCH) {
    for (const accounts of [[ACCOUNT], [ACCOUNT, 'Backup'], [OLD, 'Backup']]) {
      const [name = ''] = accounts;
      it(`touch ${size.join('×')}, fr-FR, ${String(accounts.length)} saved, “${name}”: its box and its keys in their places`, async () => {
        const p = await start('touch', size, 'fr-FR', accounts);
        await live(p);
        const places = (): number[] =>
          [part(p, 'slot'), part(p, 'title'), part(p, 'liveRow')].flatMap((each) => {
            const { top, bottom } = box(each);
            return [Math.round(top), Math.round(bottom)];
          });
        const before = places();
        p.act(() => p.playback.zap(1));
        p.clock.advance(400);
        await atRest();
        expect(part(p, 'slot').textContent).toContain(playerFr['player.starting']);
        expect(places()).toEqual(before);
      });
    }
  }
});

describe('the Staging badge on touch (CHORE-PLAYER-15)', () => {
  for (const size of TOUCH) {
    it(`${size.join('×')}, fr-FR: on no title, no button and not on the table`, async () => {
      const p = await start('touch', size, 'fr-FR', [ACCOUNT, 'Backup'], true);
      await live(p);
      const badge = [...p.host.querySelectorAll('p')].find(
        (each) => each.textContent === shellFr['shell.staging'],
      );
      if (badge === undefined) throw new Error('no badge');
      const at = box(badge);
      expect(at.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
      expect(at.height).toBeGreaterThan(at.width);
      const buttons = [...p.host.querySelectorAll('button')].filter((each) => each !== p.picture());
      for (const each of [...buttons, part(p, 'title'), part(p, 'slot')]) {
        const other = box(each);
        const over =
          at.left < other.right - 0.5 &&
          at.right > other.left + 0.5 &&
          at.top < other.bottom - 0.5 &&
          at.bottom > other.top + 0.5;
        expect(over ? each.textContent : '').toBe('');
      }
    });
  }
});

describe('TV, unchanged: one line, and Last channel’s word', () => {
  for (const [mode, size] of [['tv', [1920, 1080]]] as const) {
    it(`${mode} ${size.join('×')}, fr-FR`, async () => {
      const p = await start(mode, size, 'fr-FR');
      await live(p);
      for (const [host, name] of [
        ['title', 'name'],
        ['bannerHead', 'bannerName'],
      ] as const) {
        const account = expectAccountWhole(part(p, host), ACCOUNT);
        expect(cut(part(p, name))).toBe(false);
        expect(account.top).toBeLessThan(box(part(p, name)).bottom - 1);
        expect(account.left).toBeGreaterThanOrEqual(box(part(p, name)).right);
      }
      expect(lastWord(p)).toBe(true);
    });
  }
});
