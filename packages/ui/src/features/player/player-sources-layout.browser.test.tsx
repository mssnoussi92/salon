// Other sources in the player (US-65; 05 §4.11.7) in a real Chromium with the real stylesheets
// (CHORE-PLAYER-13): the sheet starts its title where its rows start; the offers of a failure that come one
// by one move nothing, in the TV's panel nor on the table of the phone, the Fold and the laptop (UI-18).
// happy-dom lays nothing out, so player-sources.test.tsx checks the behaviour and this file the boxes. A
// stand-in policy whose state the test writes. Placeholders only: accounts "Trial Monday", "Backup" and
// "Spare" on provider.example.
import {
  lineOf,
  listWith,
  type AccountView,
  type OtherSourcesState,
  type SourceAccountRow,
  type SourceCandidate,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
} from '@salon/core/domain';
import { writable, type PlayContext, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import halt from './halt.module.css';
import { labelFor } from '../errors/test-support.ts';
import { playerFr } from './messages.fr.ts';
import player from './player.module.css';
import sheetStyles from './sources.module.css';
import { contextOf, FILM, startPlayer, stopPlayers, type Player } from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
});

const A = contextOf(FILM).accountId;
const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const B = idOf(7);
const C = idOf(8);
const D = idOf(9);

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

/** Account `id`'s copy of the film (its own port on provider.example); `likely`: labelled. */
function copyOf(id: AccountId, level: SourceCandidate['level'] = 'exact'): SourceCandidate {
  const library = libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 9007 }),
  );
  const item = { ...FILM, id: `${FILM.id}-${id.slice(-1)}` };
  return {
    accountId: id,
    item,
    itemKey: itemKeyOf(library, 'movie', item.id),
    level,
    langHint: [],
  };
}

const OFFERS = [copyOf(B), copyOf(C, 'likely')];

type Run = Extract<OtherSourcesState, { readonly failure: unknown }>;
type WithoutFailure<S> = S extends unknown ? Omit<S, 'failure'> : never;
/** A state of the failure's run, without the failure. */
type Shown = WithoutFailure<Run>;
/** What the policy says next of this failure. */
type Say = (next: Shown) => Promise<void>;

/** The film failed on Trial Monday in `mode` at `width` × `height`; by default two copies are offered. */
async function offered(
  mode: UiMode,
  width: number,
  height: number,
  first: Shown = { s: 'offers', offers: OFFERS },
): Promise<Player & { readonly say: Say }> {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const state = writable<OtherSourcesState>({ s: 'idle' });
  const rows: SourceAccountRow[] = OFFERS.map((copy) => ({
    accountId: copy.accountId,
    copies: [copy],
    word: null,
    busy: false,
  }));
  let failedCtx: PlayContext | null = null;
  const p = await startPlayer({
    uiMode: mode,
    locale: 'fr-FR',
    sources: () => ({
      state,
      notice: writable(null),
      accounts: writable([
        view(A, 1, 'Trial Monday'),
        view(B, 2, 'Backup'),
        view(C, 3, 'Spare'),
        view(D, 4, 'Third'),
      ]),
      lineOf,
      listWith,
      list: () => {
        const ctx = failedCtx;
        if (ctx === null) return null;
        const origin = { accountId: ctx.accountId, itemKey: ctx.itemKey, item: ctx.item };
        return { origin, playing: null, rows: writable(rows), done: Promise.resolve(rows) };
      },
      choose: () => Promise.resolve(),
      retryOrigin: () => Promise.resolve(),
      leave: () => undefined,
      nextElsewhere: () => Promise.resolve(null),
    }),
  });
  const ctx = await p.open(FILM);
  failedCtx = ctx;
  p.act(() => p.playback.playing());
  const error = appError('STREAM_FAILED', 'play');
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
  const failure = { ctx, error, external: [] };
  const say: Say = async (next) => {
    p.act(() => state.set({ ...next, failure }));
    await atRest();
  };
  await say(first);
  return { ...p, say };
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

/** Where an element's words start: its box's start plus its padding at the start. */
const wordsStart = (element: Element): number =>
  box(element).left + Number.parseFloat(getComputedStyle(element).paddingLeft);

describe('the TV’s offers', () => {
  it('buttons as wide as their words, on a row that wraps', async () => {
    const p = await offered('tv', 1920, 1080);
    const row = p.host.querySelector(`.${sheetStyles.row ?? 'none'}`);
    if (row === null) throw new Error('no row of offers');
    const offers = [...p.host.querySelectorAll<HTMLElement>(`.${sheetStyles.offer ?? 'none'}`)];
    expect(offers).toHaveLength(2);
    for (const offer of offers) expect(box(offer).width).toBeLessThan(box(row).width - 1);
  });
});

describe('offers that come one by one (CORE-21b): nothing on the panel moves, from its first moment', () => {
  const THREE = [...OFFERS, copyOf(D)];
  const ASK: Shown = { s: 'looking', offering: true };
  /** The first moment, and what may come after it while the panel stays. */
  const LOOKS: readonly (readonly [name: string, states: readonly [Shown, ...Shown[]]])[] = [
    [
      'three offers',
      [
        ASK,
        { s: 'offers', offers: THREE.slice(0, 1), looking: true },
        { s: 'offers', offers: OFFERS, looking: true },
        { s: 'offers', offers: THREE },
      ],
    ],
    [
      'one offer',
      [
        ASK,
        { s: 'offers', offers: THREE.slice(0, 1), looking: true },
        { s: 'offers', offers: THREE.slice(0, 1) },
      ],
    ],
    ['no offer', [ASK, { s: 'none', tried: [], doubt: 'partly' }]],
    ['Automatically, not found', [{ s: 'looking' }, { s: 'none', tried: [] }]],
    ['Automatically, partly', [{ s: 'looking' }, { s: 'none', tried: [], doubt: 'partly' }]],
    ['Automatically, unsure', [{ s: 'looking' }, { s: 'none', tried: [], doubt: 'unsure' }]],
    ['Automatically, tried', [{ s: 'looking' }, { s: 'none', tried: [B, C, D] }]],
  ];
  /** The TV's panel; elsewhere the table's offers and what to do (UI-18). */
  const keysOf = (p: Player): HTMLElement[] => [
    ...p.host.querySelectorAll<HTMLElement>(
      `.${player.failure ?? 'none'} button, .${halt.places ?? 'none'} button, .${halt.row ?? 'none'} button`,
    ),
  ];
  const isOver = (one: DOMRect, other: DOMRect): boolean =>
    one.left < other.right - 0.5 &&
    other.left < one.right - 0.5 &&
    one.top < other.bottom - 0.5 &&
    other.top < one.bottom - 0.5;

  for (const [mode, width, height] of [
    // The closed Fold, a phone, the open Fold, a phone held sideways.
    ['touch', 344, 882],
    ['touch', 390, 844],
    ['touch', 390, 700],
    ['touch', 360, 640],
    ['touch', 884, 1104],
    ['touch', 1104, 884],
    ['touch', 915, 412],
    ['touch', 882, 344],
    ['desktop', 1366, 768],
    ['tv', 1920, 1080],
  ] as const) {
    it.each(LOOKS)(`${mode} ${String(width)}×${String(height)}: %s`, async (_, states) => {
      const [start, ...others] = states;
      const p = await offered(mode, width, height, start);
      const words = labelFor('retry', 'fr');
      const first = new Map(keysOf(p).map((key) => [key, box(key)]));
      const [back, choose] = [labelFor('back', 'fr'), playerFr['player.sources.choose']];
      const wanted = {
        tv: [words, back, expect.any(String), playerFr['player.sources.more']],
        desktop: [choose, words, back],
        touch: [choose, words],
      }[mode];
      expect([...first.keys()].map((key) => key.textContent)).toEqual(wanted);
      const seen = new Map(first);
      const wrong: string[] = [];
      for (const next of others) {
        await p.say(next);
        for (const key of keysOf(p)) {
          const [now, before] = [box(key), seen.get(key)];
          // One that comes takes the place of nothing that was there.
          if (before === undefined && [...seen.values()].some((one) => isOver(now, one))) {
            wrong.push(`${key.textContent} covers another's place`);
          }
          if (before !== undefined && (now.left !== before.left || now.top !== before.top)) {
            const [across, down] = [now.left - before.left, now.top - before.top];
            wrong.push(`${key.textContent} moved by ${String(across)}, ${String(down)}`);
          }
          seen.set(key, now);
        }
        expect(wrong.join('; ')).toBe('');
        for (const key of first.keys()) expect(key.isConnected).toBe(true);
      }
    });
  }
});

describe('offers centred on the panel (CORE-21b): a wider one beside them moves them by nothing', () => {
  // In a box as wide as its widest key, a new key moved the others by 1/64 px, with some fonts only.
  for (const [mode, width, height] of [['tv', 1920, 1080]] as const) {
    it(`${mode} ${String(width)}×${String(height)}: whatever the letters’ width`, async () => {
      const p = await offered(mode, width, height, { s: 'looking', offering: true });
      const letters = document.createElement('style');
      p.host.append(letters);
      for (let step = 0; step < 20; step++) {
        letters.textContent = `button, p { letter-spacing: ${String(step * 0.026)}px !important; }`;
        await p.say({ s: 'offers', offers: OFFERS.slice(0, 1), looking: true });
        const key = p.host.querySelector(`.${sheetStyles.offer ?? 'none'}`);
        if (key === null) throw new Error('no offer');
        const alone = box(key).left;
        await p.say({ s: 'offers', offers: OFFERS });
        expect(box(key).left).toBe(alone);
      }
    });
  }
});

describe('the sheet’s title in line with its rows', () => {
  for (const [mode, width, height] of [
    ['touch', 344, 882],
    ['touch', 412, 915],
    ['touch', 884, 1104],
    ['desktop', 1366, 768],
    ['tv', 1920, 1080],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}`, async () => {
      const p = await offered(mode, width, height);
      p.act(() =>
        p.button(playerFr[mode === 'tv' ? 'player.sources.more' : 'player.sources.choose']).click(),
      );
      await atRest();
      const sheet = document.querySelector('[role="dialog"]');
      const title = sheet?.querySelector('h2');
      const subtitle = sheet?.querySelector(`.${sheetStyles.subtitle ?? 'none'}`);
      const row = sheet?.querySelector(`.${sheetStyles.choice ?? 'none'}`);
      const foot = sheet?.querySelector(`.${sheetStyles.foot ?? 'none'}`);
      if (title == null || subtitle == null || row == null || foot == null) {
        throw new Error('no sheet, or no title, item title, row or foot line');
      }
      const start = wordsStart(title);
      expect(Math.abs(wordsStart(subtitle) - start)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(wordsStart(row) - start)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(wordsStart(foot) - start)).toBeLessThanOrEqual(0.5);
    });
  }
});
