// A live channel's controls on the phone and the tablet in a real Chromium with the real
// stylesheets (BUG-PLY-14). The bottom row: ▲ ▼, List, Last channel and Full screen whole, on
// screen, a finger's size and apart, at the Fold 4's widths and a phone's, in English and French
// (on main Last channel's word pushed Full screen off a 412 px screen). The account that plays, with
// two or more saved accounts, never cut in the title and the live banner: the channel's name is
// (on main both were, "FR: Example Monde · Exa…", as grouped Live TV zapped to another account).
// The banner's card keeps its height and its clock as a channel starts, and the Staging badge lies
// on nothing (CHORE-PLAYER-15).
// TV and the desktop keep their one line and Last channel's word. happy-dom lays nothing out:
// player-last, player-banner and player-sources.test.tsx check the behaviour. Placeholders only.
import { lineOf, listWith, type AccountView } from '@salon/core/app';
import { accountIdFromBytes, appError, type AccountId } from '@salon/core/domain';
import { writable, type PlaybackTracks, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { shellFr } from '../../shell/messages.fr.ts';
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
  settle,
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

/** Lets the renders and the controls' fade (05 §2.9) finish. */
async function still(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 400));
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
  await settle();
  await still();
}

/** Each button of `row` whole on screen, at least 44 px each way (05 §5.8), on one line, apart. */
function expectWhole(row: HTMLElement, names: readonly string[]): void {
  const buttons = [...row.querySelectorAll('button')];
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(names);
  const boxes = buttons.map(box);
  for (const [i, one] of boxes.entries()) {
    expect(one.left).toBeGreaterThanOrEqual(-0.5);
    expect(one.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
    expect(one.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
    expect(one.width).toBeGreaterThanOrEqual(44);
    expect(one.height).toBeGreaterThanOrEqual(44);
    expect(one.top).toBeCloseTo(boxes[0]?.top ?? -1, 0);
    const next = boxes[i + 1];
    if (next !== undefined) expect(next.left).toBeGreaterThanOrEqual(one.right + 7.5);
  }
}

const rowNames = (locale: Locale, last: boolean): string[] => [
  WORDS[locale]['player.channel.up'],
  WORDS[locale]['player.channel.down'],
  WORDS[locale]['player.guide.open'],
  ...(last ? [WORDS[locale]['player.channel.last.to'](LONG)] : []),
  WORDS[locale]['player.fullscreen'],
];

/** Last channel's word is drawn beside its icon. */
const lastWord = (p: Player): boolean => box(part(p, 'pillWord')).width > 0;

describe('the live bottom row on touch: every control whole', () => {
  for (const size of TOUCH) {
    for (const locale of LOCALES) {
      it(`${size.join('×')}, ${locale}: with Last channel, and without`, async () => {
        const p = await start('touch', size, locale);
        await live(p, false);
        expectWhole(part(p, 'liveRow'), rowNames(locale, false));
        p.act(() => p.playback.zap(1));
        p.clock.advance(400);
        p.act(() => p.playback.playing());
        await still();
        expectWhole(part(p, 'liveRow'), rowNames(locale, true));
        // The phone upright has no room for its word: the icon, named for screen readers.
        expect(lastWord(p)).toBe(size[0] >= 600);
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
    await still();
    expectWhole(part(p, 'liveRow'), rowNames('fr-FR', true));
    p.act(() => void p.playback.stop('external'));
    await still();
    expectWhole(part(p, 'liveRow'), rowNames('fr-FR', true));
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
      it(`touch ${size.join('×')}, ${locale}: whole in the title and the banner, the name gives way`, async () => {
        const p = await start('touch', size, locale);
        await live(p);
        const title = part(p, 'title');
        const account = expectAccountWhole(title, ACCOUNT);
        const name = part(p, 'name');
        const tag = title.lastElementChild;
        if (tag === null) throw new Error('no Live tag');
        expect(box(tag).right).toBeLessThanOrEqual(box(title).right + 0.5);
        expect(box(tag).top).toBeLessThan(box(name).bottom);
        const banner = part(p, 'banner');
        const inBanner = expectAccountWhole(banner, ACCOUNT);
        const bannerName = part(p, 'bannerName');
        const phone = size[0] < 600;
        // On the phone a line of its own under the name; else beside it.
        expect(account.top >= box(name).bottom - 0.5).toBe(phone);
        expect(inBanner.top >= box(bannerName).bottom - 0.5).toBe(phone);
        // The name gives way (always on the phone), with enough of it left to know the channel by:
        // five times the font's size.
        expect(!phone || (cut(name) && cut(bannerName))).toBe(true);
        for (const shown of [name, bannerName]) {
          const em = Number.parseFloat(getComputedStyle(shown).fontSize);
          expect(box(shown).width).toBeGreaterThanOrEqual(5 * em);
        }
        const clock = box(part(p, 'bannerClock'));
        expect(clock.right).toBeLessThanOrEqual(box(banner).right);
        expect(clock.bottom).toBeLessThanOrEqual(box(banner).bottom);
        expect(box(banner).bottom).toBeLessThanOrEqual(box(part(p, 'liveRow')).top);
      });
    }
  }

  for (const size of [TOUCH[0], TOUCH[2]]) {
    it(`touch ${size.join('×')}, fr-FR: whole while the channel starts; the chip clear of the title`, async () => {
      const p = await start('touch', size, 'fr-FR');
      await live(p);
      p.act(() => p.playback.zap(1));
      p.clock.advance(400);
      await still();
      expect(part(p, 'banner').textContent).toContain(playerFr['player.starting']);
      // Beside "Starting…" and the clock, the narrowest phone may cut it: most of it stays.
      if (size[0] >= 400) expectAccountWhole(part(p, 'banner'), ACCOUNT);
      const source = part(p, 'bannerSource');
      const em = Number.parseFloat(getComputedStyle(source).fontSize);
      expect(box(source).width).toBeGreaterThanOrEqual(5 * em);
      const state = box(part(p, 'bannerState'));
      expect(state.right).toBeLessThanOrEqual(box(part(p, 'bannerClock')).left + 0.5);
      // The sound prompt, in the state chip under the top bar.
      p.act(() => p.playback.playing({ muted: true }));
      await still();
      expect(box(part(p, 'status')).top).toBeGreaterThanOrEqual(box(part(p, 'title')).bottom);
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
      await still();
      expectAccountWhole(part(p, 'title'), ACCOUNT);
      expect(cut(part(p, 'name'))).toBe(true);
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

describe('the banner’s card while a channel starts (CHORE-PLAYER-15)', () => {
  const OLD = 'A long account name of the whole house';
  for (const size of TOUCH) {
    for (const accounts of [[ACCOUNT], [ACCOUNT, 'Backup'], [OLD, 'Backup']]) {
      const [name = ''] = accounts;
      it(`touch ${size.join('×')}, fr-FR, ${String(accounts.length)} saved, “${name}”: one height, the clock in its place`, async () => {
        const p = await start('touch', size, 'fr-FR', accounts);
        await live(p);
        const clock = () => box(part(p, 'bannerClock'));
        const [before, at] = [box(part(p, 'banner')), clock()];
        p.act(() => p.playback.zap(1));
        p.clock.advance(400);
        await still();
        const state = part(p, 'bannerState');
        expect(state.textContent).toBe(playerFr['player.starting']);
        const card = box(part(p, 'banner'));
        expect(card.height).toBeCloseTo(before.height, 0);
        expect(clock().top).toBeCloseTo(at.top, 0);
        expect(clock().right).toBeCloseTo(at.right, 0);
        expect(clock().right).toBeLessThanOrEqual(card.right);
        // Whole, on screen, over nothing.
        expect(box(state).right).toBeLessThanOrEqual(card.right);
        expect(box(state).bottom).toBeLessThanOrEqual(card.bottom);
        const apart =
          box(state).right <= clock().left + 0.5 || box(state).top >= clock().bottom - 0.5;
        expect(apart).toBe(true);
      });
    }
  }
});

describe('the Staging badge on touch (CHORE-PLAYER-15)', () => {
  for (const size of TOUCH) {
    it(`${size.join('×')}, fr-FR: on no title, no button and not on the banner`, async () => {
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
      for (const each of [...buttons, part(p, 'title'), part(p, 'banner')]) {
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

describe('TV and the desktop, unchanged: one line, and Last channel’s word', () => {
  for (const [mode, size] of [
    ['tv', [1920, 1080]],
    ['desktop', [1366, 768]],
  ] as const) {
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
