// Other sources in the player (US-65; 05 §4.11.7), in the real shell and focus engine over the
// stand-in controller, a manual Clock and PLY-28's real policy (its finder a stand-in): the failure
// panel's offers ("Looking…", the offers labelled, "Trying “‹nickname›”…", "Not in your other
// accounts", "Also tried: …", Other sources…), which never take the focus; the notice and the
// source line once a copy plays; Try again plays the first source; the sheet from ⋯ More and from
// the panel; a zap or Back cancels; with one saved account nothing new shows. A copy of the film's card
// chosen there is the film on screen once it plays (CORE-20). French words too.
// Placeholders only (AGENTS.md rule 2): accounts "Trial Monday", "Backup" and "Spare" on
// provider.example.
import {
  createCardMemory,
  createOtherSources,
  lineOf,
  listWith,
  OTHER_SOURCES_MODES,
  type AccountItem,
  type AccountSearch,
  type AccountView,
  type BusyRefusal,
  type FindOpts,
  type FindOrigin,
  type FindRun,
  type LibraryService,
  type OtherSourcesHandle,
  type SourceCandidate,
  type TitleCard,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ItemKey,
  type ItemSummary,
  type LibraryKey,
} from '@salon/core/domain';
import {
  writable,
  type Db,
  type ExternalOutcome,
  type Logger,
  type PlayContext,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineScreen } from '../../shell/screen.ts';
import type { FeatureModule, TogetherLists } from '../../shell/types.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { ACCOUNT, cached, fakeCatalogue } from '../browse/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { fakePages } from '../movie-detail/test-support.tsx';
import { episodeItem } from '../series-detail/episodes.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import sourcesStyles from './sources.module.css';
import {
  contextOf,
  FILM,
  filmContextOf,
  filmList,
  handOver,
  haltOf,
  HOME_TITLE,
  liveChannels,
  ROUTE,
  settle,
  moreRows,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type FakePlayback,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

let dom: Dom;
const policies: OtherSourcesHandle[] = [];
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  for (const policy of policies.splice(0)) policy.dispose();
  dom.restore();
});

const A = contextOf(FILM).accountId;
const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const B = idOf(7);
const C = idOf(8);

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

const THREE = [view(A, 1, 'Trial Monday'), view(B, 2, 'Backup'), view(C, 3, 'Spare')];

/** `item` with no year: the key left out (exactOptionalPropertyTypes), not undefined. */
function yearless(item: ItemSummary): ItemSummary {
  const out = { ...item };
  Reflect.deleteProperty(out, 'year');
  return out;
}

/** Account `id`'s server: its own port on provider.example. */
const libraryOf = (id: AccountId): LibraryKey =>
  libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: 'provider.example',
      port: 9000 + parseInt(id.slice(-2), 16),
    }),
  );

/** Account `id`'s copy of `item`, at `level`. */
function copyOf(
  item: ItemSummary,
  id: AccountId,
  level: SourceCandidate['level'] = 'exact',
  extra: Partial<ItemSummary> = {},
): SourceCandidate {
  const copy: ItemSummary = { ...item, id: `${item.id}-${id.slice(-1)}`, ...extra };
  return {
    accountId: id,
    item: copy,
    itemKey: itemKeyOf(libraryOf(id), item.kind, copy.id),
    level,
    langHint: ['fr'],
  };
}

/** The finder's stand-in: each account's answer, at once or when the test lets it go. */
class Finder {
  readonly answers = new Map<AccountId, AccountSearch>();
  readonly signals: AbortSignal[] = [];
  holding = false;
  /** One more account is looked in, and never answers. */
  isOpen = false;
  private held: (() => void)[] = [];
  private results: WritableStore<readonly AccountSearch[]> | null = null;
  private readonly order: () => readonly AccountId[];
  constructor(order: () => readonly AccountId[]) {
    this.order = order;
  }

  give(...candidates: SourceCandidate[]): void {
    for (const c of candidates) {
      const was = this.answers.get(c.accountId);
      const before = was?.state === 'found' ? was.candidates : [];
      this.answers.set(c.accountId, {
        state: 'found',
        accountId: c.accountId,
        candidates: [...before, c],
      });
    }
  }

  release(): void {
    const held = this.held;
    this.held = [];
    for (const go of held) go();
  }

  /** Account `id` answers while the others are still looked in. */
  tell(id: AccountId): void {
    const answer = this.answers.get(id);
    if (answer === undefined) throw new Error('no answer to tell');
    this.results?.update((rows) => rows.map((row) => (row.accountId === id ? answer : row)));
  }

  find(origin: FindOrigin, opts: FindOpts & { readonly signal?: AbortSignal }): FindRun {
    if (opts.signal !== undefined) this.signals.push(opts.signal);
    const ids = this.order().filter(
      (id) => id !== origin.accountId && !(opts.exclude ?? []).includes(id),
    );
    const rows = ids.map(
      (id): AccountSearch => this.answers.get(id) ?? { state: 'not-found', accountId: id },
    );
    const results = writable<readonly AccountSearch[]>(
      [...ids, ...(this.isOpen ? [idOf(99)] : [])].map((id) => ({
        state: 'looking',
        accountId: id,
      })),
    );
    this.results = results;
    const answer = (): readonly AccountSearch[] => {
      results.set(rows);
      return rows;
    };
    const done = this.holding
      ? new Promise<readonly AccountSearch[]>((resolve) => {
          this.held.push(() => resolve(answer()));
        })
      : Promise.resolve().then(answer);
    return { results, done };
  }
}

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };

function memoryDb(): Db {
  const rows = new Map<string, unknown>();
  const db: Pick<Db, 'get' | 'put'> = {
    get: <T,>(store: string, key: unknown) =>
      Promise.resolve(rows.get(`${store}/${String(key)}`) as T | undefined),
    put: <T,>(store: string, value: T) => {
      rows.set(`${store}/${(value as { readonly key: string }).key}`, value);
      return Promise.resolve();
    },
  };
  return db as Db;
}

/** The controller's intents, as it counts them: a play, a zap, Last channel, a stop. */
function countIntents(playback: FakePlayback): WritableStore<number> {
  const intents = writable(0);
  const bump = (): void => intents.set(intents.get() + 1);
  const play = playback.play.getMockImplementation();
  const zap = playback.zap.getMockImplementation();
  const back = playback.previousChannel.getMockImplementation();
  const stop = playback.stop.getMockImplementation();
  if (play === undefined || zap === undefined || back === undefined || stop === undefined) {
    throw new Error('the stand-in has no implementation');
  }
  playback.play.mockImplementation((ctx) => {
    bump();
    return play(ctx);
  });
  playback.zap.mockImplementation((step) => {
    bump();
    zap(step);
  });
  playback.previousChannel.mockImplementation(() => {
    bump();
    back();
  });
  playback.stop.mockImplementation((reason) => {
    bump();
    return stop(reason);
  });
  return intents;
}

interface Setup {
  readonly p: Player;
  readonly finder: Finder;
  readonly policy: () => OtherSourcesHandle;
  readonly accounts: WritableStore<readonly AccountView[]>;
}

async function setup(
  options: {
    readonly uiMode?: UiMode;
    readonly locale?: 'fr-FR';
    readonly accounts?: readonly AccountView[];
    /** The card met (CORE-20). Default: none, as when no screen noted one. */
    readonly card?: TitleCard;
    readonly player?: Pick<PlayerOptions, 'accounts' | 'services' | 'pages' | 'busyRetry'>;
  } = {},
): Promise<Setup> {
  const accounts = writable<readonly AccountView[]>(options.accounts ?? THREE);
  const finder = new Finder(() => accounts.get().map((one) => one.id));
  const memory = createCardMemory({ byTitle: () => true });
  if (options.card !== undefined) memory.note(options.card);
  let made: OtherSourcesHandle | null = null;
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...options.player,
    sources: (playback, clock) => {
      const policy = createOtherSources({
        playback,
        intents: countIntents(playback),
        finder,
        accounts,
        // An episode is looked for by its place in the series (CORE-20's test).
        episodePlace: () => Promise.resolve({ season: 1, number: 1 }),
        cards: {
          of: (key) => memory.of(key),
          choice: () => ({ accounts: [A, B, C], languages: [] }),
          same: () => Promise.resolve(null),
        },
        db: memoryDb(),
        clock,
        log: silent,
      });
      made = policy;
      policies.push(policy);
      return {
        state: policy.state,
        notice: policy.notice,
        accounts,
        lineOf,
        listWith,
        list: (signal) => policy.list(signal),
        choose: (candidate) => policy.choose(candidate),
        retryOrigin: () => policy.retryOrigin(),
        leave: () => {
          policy.leave();
        },
        nextElsewhere: () => Promise.resolve(null),
      };
    },
  });
  // The setting is "Switch automatically" unless the device chose (CHORE-PLAYER-16); most of these are "Ask me".
  await (made as OtherSourcesHandle | null)?.setMode('ask');
  return {
    p,
    finder,
    accounts,
    policy: () => {
      if (made === null) throw new Error('no policy');
      return made;
    },
  };
}

const FAILED = appError('STREAM_FAILED', 'play');

/** Sources, in ⋯ More: the row of the options sheet of the phone and the laptop. The TV's holds the accounts themselves. */
const openSources = (): void =>
  document.querySelector<HTMLElement>('[data-focus-id$=".sources"]')?.click();

/** The controller gives up on `ctx`: the release, then `failed`; the policy's turn settles. */
async function fail(p: Player, ctx: PlayContext, error = FAILED): Promise<void> {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
  await settle();
}

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
/** The account that plays, under the title: "·, Backup". */
const sourceOf = (p: Player): string =>
  p.host.querySelector(`.${sourcesStyles.source ?? 'none'}`)?.textContent ?? '';
/** What the wall says while nothing plays. */
const wall = (p: Player): string => plain(haltOf(p)?.words ?? '');
const buttons = (p: Player): string[] =>
  Array.from(p.host.querySelectorAll('button'), (b) => b.textContent ?? '');
const offer = (name: string): string => playerEn['player.sources.offer'](name);
/** Nicknames come isolated (bidi.ts): the words without the isolates, to compare. */
const plain = (text: string): string => text.replace(/[⁦-⁩]/g, '');
const plainText = (p: Player): string => plain(p.text());
const plainButtons = (p: Player): string[] => buttons(p).map(plain);

/** The film from Trial Monday, playing; Backup has a sure copy, Spare one with no year. */
async function film(s: Setup): Promise<PlayContext> {
  const ctx = await s.p.open({ ...FILM, year: 2019 });
  s.p.act(() => s.p.playback.playing());
  return ctx;
}

describe('"Ask me": the failure panel offers the other accounts\' copies (05 §4.11.7)', () => {
  it("looks, then offers each account's best copy, sure matches first, the others labelled", async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(yearless(FILM), C, 'likely'), copyOf({ ...FILM, year: 2019 }, B));
    finder.holding = true;
    const ctx = await film(s);
    await fail(p, ctx);
    expect(p.text()).toContain(playerEn['player.sources.looking']);
    expect(plainButtons(p)).toContain(playerEn['player.sources.choose']);
    // Choose the source has the focus and keeps it while the offers arrive.
    expect(p.focused()).toBe('sources-more');
    finder.release();
    await settle();
    expect(p.text()).not.toContain(playerEn['player.sources.looking']);
    const shown = plainButtons(p);
    const backup = shown.indexOf(plain(offer('Backup')));
    const spare = shown.indexOf(`${plain(offer('Spare'))}${playerEn['player.sources.label.year']}`);
    expect(backup).toBeGreaterThan(-1);
    expect(spare).toBeGreaterThan(backup);
    expect(shown.indexOf(playerEn['player.sources.choose'])).toBeGreaterThan(spare);
    expect(p.focused()).toBe('sources-more');
    // Side by side over the keys: Up reaches them, Down comes back.
    p.press('up');
    expect(p.focused()).toBe('offer-0');
    p.press('right');
    expect(p.focused()).toBe('offer-1');
    p.press('down');
    expect(p.focused()).toBe('sources-more');
  });

  it('each offer comes as soon as it is found, after those there; Back stops the look (CORE-21b)', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(yearless(FILM), B, 'likely'), copyOf({ ...FILM, year: 2019 }, C));
    finder.holding = true;
    // Until it ends: another account never answers.
    finder.isOpen = true;
    await fail(p, await film(s));
    const offers = (): string[] => plainButtons(p).filter((words) => words.startsWith('Play from'));
    const unsure = `${plain(offer('Backup'))}${playerEn['player.sources.label.year']}`;
    p.act(() => finder.tell(B));
    await settle();
    expect(offers()).toEqual([unsure]);
    expect(p.text()).toContain(playerEn['player.sources.looking']);
    p.press('up');
    expect(p.focused()).toBe('offer-0');
    const focused = document.activeElement;
    // A better one comes: after it, and the focus stays on the same key.
    p.act(() => finder.tell(C));
    await settle();
    expect(offers()).toEqual([unsure, plain(offer('Spare'))]);
    expect(document.activeElement).toBe(focused);
    expect(finder.signals.map(({ aborted }) => aborted)).toEqual([false]);
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(finder.signals.map(({ aborted }) => aborted)).toEqual([true]);
  });

  it('an offer plays its copy: "Trying…", then the notice for 4 s and the source line', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    // Two saved accounts or more: the top bar names the account in use.
    expect(plain(sourceOf(p))).toContain('Trial Monday');
    await fail(p, ctx);
    p.act(() => p.button(offer('Backup')).click());
    const copy = p.playback.last();
    expect(copy.accountId).toBe(B);
    expect(copy.origin?.itemKey).toBe(ctx.itemKey);
    expect(plainText(p)).toContain(plain(playerEn['player.sources.trying']('Backup')));
    // The panel keeps the first failure's words while the copy starts.
    expect(p.text()).toContain(labelFor('retry'));
    p.act(() => p.playback.playing());
    await settle();
    expect(p.text()).not.toContain(labelFor('retry'));
    // The panel goes straight into playing: the focus on the seek bar, never on ‹ Back.
    expect(p.focused()).toBe('seek');
    expect(plainText(p)).toContain(plain(playerEn['player.sources.notice']('Backup')));
    expect(plain(sourceOf(p))).toContain('Backup');
    expect(p.slider()).not.toBeNull();
    p.act(() => p.clock.advance(4_000));
    expect(plainText(p)).not.toContain(plain(playerEn['player.sources.notice']('Backup')));
    expect(plain(sourceOf(p))).toContain('Backup');
  });

  it('by keys: OK on an offer, then the copy plays with the focus on the seek bar', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    p.press('up');
    expect(p.focused()).toBe('offer-0');
    p.press('ok');
    expect(p.playback.last().accountId).toBe(B);
    expect(plainText(p)).toContain(plain(playerEn['player.sources.trying']('Backup')));
    // The offer went with "Trying…": the focus stays in the panel, never on ‹ Back.
    expect(p.focused()).toBe('sources-more');
    p.act(() => p.playback.playing());
    await settle();
    expect(p.focused()).toBe('seek');
    // OK on the seek bar does not close the film it rescued.
    p.press('ok');
    await settle();
    expect(p.text()).not.toContain(HOME_TITLE);
  });

  it('nothing found: "Not in your other accounts", and Other sources… stays', async () => {
    const s = await setup();
    const ctx = await film(s);
    await fail(s.p, ctx);
    expect(s.p.text()).toContain(playerEn['player.sources.none']);
    expect(buttons(s.p)).toContain(playerEn['player.sources.choose']);
  });

  it('nothing found, but an account was looked at in part: the panel says that, and the list which one (CORE-21)', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.answers.set(B, { state: 'not-found', accountId: B, partly: true });
    await fail(p, await film(s));
    expect(p.text()).toContain(playerEn['player.sources.partly']);
    expect(p.text()).not.toContain(playerEn['player.sources.none']);
    p.act(() => p.button(playerEn['player.sources.choose']).click());
    await settle();
    expect(p.text()).toContain(playerEn['player.sources.word.partly']);
  });

  it('Try again plays the first source from its own account, after a copy failed too', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    p.act(() => p.button(offer('Backup')).click());
    await fail(p, p.playback.last());
    // The offer that failed is gone; the panel words the first failure.
    expect(plainButtons(p)).not.toContain(plain(offer('Backup')));
    p.act(() => p.button(labelFor('retry')).click());
    const again = p.playback.last();
    expect(again.accountId).toBe(A);
    expect(again.itemKey).toBe(ctx.itemKey);
    expect(again.origin).toBeUndefined();
  });
});

describe('"Switch automatically"', () => {
  it('tries the copies and says so; none played: "Also tried: …" under Try again', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    await s.policy().setMode('auto');
    const ctx = await film(s);
    await fail(p, ctx);
    expect(plainText(p)).toContain(plain(playerEn['player.sources.trying']('Backup')));
    expect(p.playback.last().accountId).toBe(B);
    await fail(p, p.playback.last());
    expect(plainText(p)).toContain(plain(playerEn['player.sources.tried']('Backup')));
    expect(p.text()).toContain(labelFor('retry'));
    expect(buttons(p)).toContain(playerEn['player.sources.choose']);
  });

  it('a copy that isn’t sure doesn’t play by itself: the panel leads to the list (CORE-21)', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B, 'likely'));
    await s.policy().setMode('auto');
    const ctx = await film(s);
    await fail(p, ctx);
    expect(p.playback.last().accountId).toBe(A);
    expect(p.text()).toContain(playerEn['player.sources.unsure']);
    expect(buttons(p)).toContain(playerEn['player.sources.choose']);
  });

  it('a copy that failed starts by itself again only once the person has left the player (CHORE-CARDS-18)', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    await s.policy().setMode('auto');
    await fail(p, await film(s));
    await fail(p, p.playback.last());
    p.act(() => p.button(labelFor('retry')).click());
    await fail(p, p.playback.last());
    // Not a second time while the person is here: the panel names its account still.
    expect(p.playback.last().accountId).toBe(A);
    expect(plainText(p)).toContain(plain(playerEn['player.sources.tried']('Backup')));
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    await fail(p, await film(s));
    expect(p.playback.last().accountId).toBe(B);
  });

  it.each(['looking', 'trying'] as const)(
    'Try again while the policy is %s asks it for the first source (`retryOrigin()`), which plays from its own account; the copies give way',
    async (step) => {
      const s = await setup();
      const { p, finder } = s;
      finder.give(copyOf(FILM, B));
      finder.holding = step === 'looking';
      await s.policy().setMode('auto');
      const retryOrigin = vi.spyOn(s.policy(), 'retryOrigin');
      const ctx = await film(s);
      await fail(p, ctx);
      expect(s.policy().state.get().s).toBe(step);
      expect(p.playback.last().accountId).toBe(step === 'looking' ? A : B);
      p.playback.play.mockClear();
      // The panel stays through the run, Try again with it (05 §4.11.7).
      p.act(() => p.button(labelFor('retry')).click());
      await settle();
      expect(retryOrigin).toHaveBeenCalledOnce();
      expect(p.playback.play).toHaveBeenCalledOnce();
      expect(p.playback.last()).toMatchObject({ accountId: A, itemKey: ctx.itemKey });
      expect(p.playback.last().origin).toBeUndefined();
      expect(s.policy().state.get().s).toBe('idle');
      p.act(() => p.playback.playing());
      expect(p.text()).not.toContain(labelFor('retry'));
    },
  );

  it('a copy plays: the notice, and the focus on the seek bar, not on ‹ Back', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    await s.policy().setMode('auto');
    const ctx = await film(s);
    await fail(p, ctx);
    expect(p.playback.last().accountId).toBe(B);
    expect(p.focused()).toBe('sources-more');
    p.act(() => p.playback.playing());
    await settle();
    expect(p.text()).not.toContain(labelFor('retry'));
    expect(plainText(p)).toContain(plain(playerEn['player.sources.notice']('Backup')));
    expect(p.focused()).toBe('seek');
  });

  it('a live copy plays: the focus on the picture', async () => {
    const LIST = liveChannels(4);
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(LIST[1] ?? FILM, B));
    await s.policy().setMode('auto');
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    await fail(p, ctx);
    expect(p.playback.last().accountId).toBe(B);
    p.act(() => p.playback.playing());
    await settle();
    expect(p.focused()).toBe('picture');
  });

  it('a live copy plays with the focus in the row under the panel: the picture has it, where the arrows zap', async () => {
    const LIST = liveChannels(4);
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(LIST[1] ?? FILM, B));
    await s.policy().setMode('auto');
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    await fail(p, ctx);
    expect(p.playback.last().accountId).toBe(B);
    // Right from Choose the source, to the channel's own keys.
    for (let i = 0; i < 6 && p.focused() !== 'channel-down'; i++) p.press('right');
    expect(p.focused()).toBe('channel-down');
    p.act(() => p.playback.playing());
    await settle();
    expect(p.focused()).toBe('picture');
  });
});

describe('a zap or Back cancels', () => {
  const LIST = liveChannels(4);

  it('a zap pressed during the offers leaves them at once, and the run ends', async () => {
    const s = await setup();
    const { p, finder } = s;
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    finder.give(copyOf(LIST[1] ?? FILM, B));
    await fail(p, ctx);
    expect(plainButtons(p)).toContain(plain(offer('Backup')));
    p.press('channelUp');
    // The banner names the channel pressed; the offers go with the panel.
    expect(plainButtons(p)).not.toContain(plain(offer('Backup')));
    expect(p.banner()).toContain('Channel 13');
    p.act(() => p.clock.advance(400));
    expect(s.policy().state.get().s).toBe('idle');
  });

  it('Back during the lookup leaves, and the lookup is aborted', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.holding = true;
    const ctx = await film(s);
    await fail(p, ctx);
    expect(p.text()).toContain(playerEn['player.sources.looking']);
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(s.policy().state.get().s).toBe('idle');
    expect(finder.signals.every((signal) => signal.aborted)).toBe(true);
  });
});

describe('the sheet (05 §4.11.7)', () => {
  it("from ⋯ More while it plays: the first source Playing, each account's copies or word", async () => {
    const s = await setup({ uiMode: 'desktop' });
    const { p, finder } = s;
    finder.give(copyOf(FILM, B, 'differs', { name: 'Film 92002 VOSTFR' }));
    await film(s);
    p.act(() => p.button(playerEn['player.more']).click());
    p.act(() => openSources());
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    const words = plain(sheet?.textContent ?? '');
    expect(words).toContain(playerEn['player.options.sources']);
    expect(words).toContain('Trial Monday');
    expect(words).toContain(playerEn['player.sources.playing']);
    expect(words).toContain('Film 92002 VOSTFR');
    expect(words).toContain(playerEn['player.sources.label.version']);
    expect(words).toContain('Spare');
    expect(words).toContain(playerEn['player.sources.word.notfound']);
    expect(words).toContain(playerEn['player.sources.foot']);
    // The focus on the first copy; OK plays it, the sheet closes.
    expect(p.focused()).toBe('player-sources.copy-0-0');
    p.press('ok');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.playback.last().accountId).toBe(B);
  });

  it('while a copy plays, the sheet opens on the next copy, not the one playing', async () => {
    const s = await setup({ uiMode: 'desktop' });
    const { p, finder } = s;
    finder.give(copyOf(FILM, B), copyOf(FILM, C));
    const ctx = await film(s);
    await fail(p, ctx);
    p.act(() => p.button(offer('Backup')).click());
    p.act(() => p.playback.playing());
    await settle();
    p.act(() => p.button(playerEn['player.more']).click());
    p.act(() => openSources());
    await settle();
    const words = plain(document.querySelector('[role="dialog"]')?.textContent ?? '');
    // The first source reads Try again; Backup's copy is the one playing.
    expect(words).toContain(playerEn['player.sources.retry']);
    expect(words).toContain(playerEn['player.sources.playing']);
    expect(p.focused()).toBe('player-sources.copy-1-0');
    p.press('ok');
    await settle();
    expect(p.playback.last().accountId).toBe(C);
  });

  it("from the panel's Other sources…: the source that failed reads Try again, and plays again", async () => {
    const s = await setup();
    const { p } = s;
    const ctx = await film(s);
    await fail(p, ctx);
    // Nothing found: Try again has the focus, Choose the source stands before it.
    expect(p.focused()).toBe('retry');
    p.press('left');
    expect(p.focused()).toBe('sources-more');
    p.press('ok');
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain(playerEn['player.sources.retry']);
    expect(p.focused()).toBe('player-sources.origin');
    // Back closes it, and the focus goes back to what opened it.
    p.press('back');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.focused()).toBe('sources-more');
    p.press('ok');
    await settle();
    p.press('ok');
    await settle();
    const again = p.playback.last();
    expect(again.accountId).toBe(A);
    expect(again.origin).toBeUndefined();
  });

  it("a copy chosen in the panel's sheet plays with the focus on the seek bar", async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    expect(p.focused()).toBe('sources-more');
    p.press('ok');
    await settle();
    expect(p.focused()).toBe('player-sources.copy-0-0');
    p.press('ok');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.playback.last().accountId).toBe(B);
    p.act(() => p.playback.playing());
    await settle();
    expect(p.focused()).toBe('seek');
  });
});

describe('the TV (UI-18; 05 §4.11.7, §4.14)', () => {
  const LIST = liveChannels(4);
  const ONE = LIST[1] ?? FILM;
  /** A film, or a channel of a list, that plays and then fails, with a copy in Backup and an unsure one in Spare. */
  async function failed(mode: 'ask' | 'auto' | 'off', live: boolean): Promise<Setup> {
    const s = await setup({ uiMode: 'tv' });
    const item = live ? ONE : { ...FILM, year: 2019 };
    s.finder.give(copyOf(item, B), copyOf(yearless(item), C, 'likely'));
    await s.policy().setMode(mode);
    if (live) {
      const ctx = await s.p.openContext(zapContextOf(LIST, 1));
      s.p.act(() => s.p.playback.playing());
      await fail(s.p, ctx);
    } else {
      await fail(s.p, await film(s));
    }
    return s;
  }

  it.each([true, false])(
    'Ask me (a channel: %s): the table says where it is, no key over the others; OK opens the sheet on the best copy, OK plays it',
    async (live) => {
      const { p } = await failed('ask', live);
      expect(haltOf(p)?.keys).toEqual([playerEn['player.sources.choose'], labelFor('retry')]);
      expect(plainText(p)).toContain('Also in “Backup” and “Spare”');
      expect(plainButtons(p).filter((words) => words.startsWith('Play from'))).toEqual([]);
      expect(p.focused()).toBe('sources-more');
      p.press('ok');
      await settle();
      expect(p.focused()).toBe('player-sources.copy-0-0');
      const rows = [...document.querySelectorAll('[role="dialog"] button')].map((row) =>
        plain(row.textContent ?? ''),
      );
      // Every row begins with its account.
      expect(rows.map((row) => /^(Trial Monday|Backup|Spare)/.test(row))).toEqual([
        true,
        true,
        true,
      ]);
      expect(rows[0]).toContain(playerEn['player.sources.retry']);
      p.press('ok');
      await settle();
      expect(p.playback.last().accountId).toBe(B);
      p.act(() => p.playback.playing());
      await settle();
      expect(p.focused()).toBe(live ? 'picture' : 'seek');
    },
  );

  it.each([true, false])(
    'Switch automatically (a channel: %s): the account that takes over, the focus on Choose the source; none played: Try again',
    async (live) => {
      const { p } = await failed('auto', live);
      expect(p.playback.last().accountId).toBe(B);
      expect(wall(p)).toContain('Backup');
      expect(p.focused()).toBe('sources-more');
      await fail(p, p.playback.last());
      // The unsure copy never starts by itself: it is for the person to choose.
      expect(p.playback.last().accountId).toBe(B);
      expect(p.focused()).toBe('retry');
    },
  );

  it('only an unsure copy: the line says where to look', async () => {
    const s = await setup({ uiMode: 'tv' });
    s.finder.give(copyOf(yearless(FILM), C, 'likely'));
    await s.policy().setMode('auto');
    await fail(s.p, await film(s));
    expect(s.p.text()).toContain(playerEn['player.sources.unsure']);
  });

  it.each([true, false])(
    'Do nothing (a channel: %s): Try again alone; the accounts are in ⋯ More',
    async (live) => {
      const { p } = await failed('off', live);
      expect(haltOf(p)?.keys).toEqual([labelFor('retry')]);
      expect(p.focused()).toBe('retry');
      for (let i = 0; i < 8 && p.focused() !== 'more'; i++) p.press('right');
      p.press('ok');
      await settle();
      const rows = [...document.querySelectorAll('[role="dialog"] button')].map((row) =>
        plain(row.textContent ?? ''),
      );
      for (const name of ['Trial Monday', 'Backup', 'Spare']) {
        expect(rows.some((row) => row.startsWith(name))).toBe(true);
      }
    },
  );

  it('a channel zaps from Choose the source too, and the run ends', async () => {
    const s = await failed('ask', true);
    s.p.press('up');
    expect(s.p.banner()).toContain('Channel 13');
    s.p.act(() => s.p.clock.advance(400));
    expect(s.policy().state.get().s).toBe('idle');
  });
});

describe('⋯ More under a failure (CHORE-PLAYER-13)', () => {
  const COPY = streamLinkEn['link.copy'];
  const source = {
    url: 'http://provider.example:8080/movie/USER/PASS/92002.mkv',
    mode: 'vod',
    container: 'mkv',
  } as const;
  const anywhere = (text: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    );
    if (found === undefined) throw new Error(`no "${text}" button`);
    return found;
  };

  /** The desktop, which offers Copy stream link; the controller's link once it let go (PLY-13). */
  async function desktop(): Promise<Setup> {
    const s = await setup({ uiMode: 'desktop' });
    s.p.playback.externalOptions.mockReturnValue(['copy-link']);
    s.p.playback.openExternally.mockImplementation((_kind, ctx) =>
      handOver(s.p.playback, ctx).then((): ExternalOutcome => ({ result: 'show-link', source })),
    );
    return s;
  }

  /** ⋯ More, Copy stream link, Continue on the warning, then Close on the link. */
  async function copyLink(p: Player): Promise<void> {
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    p.act(() => anywhere(COPY).click());
    await settle();
    p.act(() => anywhere(streamLinkEn['link.warning.continue']).click());
    await settle();
    expect(document.querySelector('textarea')?.value).toBe(source.url);
    p.act(() => anywhere(streamLinkEn['link.close']).click());
    await settle();
  }

  it('"Do nothing": no offer and no Other sources… on the panel, but ⋯ More has Other sources, whose sheet plays a copy', async () => {
    const s = await setup({ uiMode: 'desktop' });
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    await s.policy().setMode('off');
    const ctx = await film(s);
    await fail(p, ctx);
    expect(plainButtons(p)).not.toContain(plain(offer('Backup')));
    expect(buttons(p)).not.toContain(playerEn['player.sources.choose']);
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    expect(moreRows()).toEqual([playerEn['player.options.sources']]);
    p.act(() => openSources());
    await settle();
    const words = plain(document.querySelector('[role="dialog"]')?.textContent ?? '');
    // The source that failed reads Try again; Backup's copy is there to choose.
    expect(words).toContain(playerEn['player.sources.retry']);
    expect(p.focused()).toBe('player-sources.copy-0-0');
    p.press('ok');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.playback.last()).toMatchObject({ accountId: B });
    expect(p.playback.last().origin?.itemKey).toBe(ctx.itemKey);
  });

  it('the link of the first source while its failure is the controller’s: nothing stops, the offers and Other sources stay', async () => {
    const s = await desktop();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    expect(plainButtons(p)).toContain(plain(offer('Backup')));
    await copyLink(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', ctx);
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(plainButtons(p)).toContain(plain(offer('Backup')));
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    expect(moreRows()).toEqual([playerEn['player.options.sources'], COPY]);
  });

  it('the link of the first source after a copy failed: the panel keeps its words, the run ends, Try again plays the first source', async () => {
    const s = await desktop();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    p.act(() => p.button(offer('Backup')).click());
    await fail(p, p.playback.last());
    expect(p.playback.state.get()).toMatchObject({ s: 'failed', ctx: { accountId: B } });
    await copyLink(p);
    // The link asked for is the first source's, whose failure the panel words; the controller was
    // on Backup's copy, so it let that go first.
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', ctx);
    expect(p.playback.stop).toHaveBeenCalledWith('external');
    expect(s.policy().state.get().s).toBe('idle');
    // The failure's panel stays, never "Playback stopped"; the run's part has gone with it.
    expect(p.text()).toContain(labelFor('retry'));
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(buttons(p)).not.toContain(playerEn['player.sources.choose']);
    // Nothing for the sheet to list now: ⋯ More holds the link alone.
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    expect(moreRows()).toEqual([COPY]);
    p.press('back');
    await settle();
    p.playback.play.mockClear();
    p.act(() => p.button(labelFor('retry')).click());
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.playback.last()).toMatchObject({ accountId: A, itemKey: ctx.itemKey });
    expect(p.playback.last().origin).toBeUndefined();
    // It plays: the view follows the controller again.
    p.act(() => p.playback.playing());
    expect(p.text()).not.toContain(labelFor('retry'));
  });

  it("a channel's first source after a copy failed: Try again plays the first channel, not the copy tuned last", async () => {
    const LIST = liveChannels(4);
    const s = await desktop();
    const { p, finder } = s;
    finder.give(copyOf(LIST[1] ?? FILM, B));
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    await fail(p, ctx);
    p.act(() => p.button(offer('Backup')).click());
    await fail(p, p.playback.last());
    expect(p.playback.state.get()).toMatchObject({ s: 'failed', ctx: { accountId: B } });
    await copyLink(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', ctx);
    expect(p.playback.stop).toHaveBeenCalledWith('external');
    expect(s.policy().state.get().s).toBe('idle');
    expect(p.text()).toContain(labelFor('retry'));
    p.playback.play.mockClear();
    p.act(() => p.button(labelFor('retry')).click());
    // The channel the controller tuned last is Backup's copy: Try again plays the first source,
    // from its own account, with its list (F2; 05 §4.11.7).
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.playback.last()).toMatchObject({ accountId: A, itemKey: ctx.itemKey });
    expect(p.playback.last().origin).toBeUndefined();
    expect(p.playback.last().zapList).toEqual(ctx.zapList);
    p.act(() => p.playback.playing());
    expect(p.text()).not.toContain(labelFor('retry'));
  });

  it("a channel's copy chosen alone, then another, both failed: Try again after the link plays the copy's origin", async () => {
    const LIST = liveChannels(4);
    const s = await desktop();
    const { p, finder } = s;
    finder.give(copyOf(LIST[1] ?? FILM, B), copyOf(LIST[1] ?? FILM, C));
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    // Backup's copy from ⋯ More's sheet while the channel plays: a play of its own (A15).
    p.act(() => p.button(playerEn['player.more']).click());
    // On the live table's options sheet its row says who plays now (UI-18; J6).
    p.act(() => openSources());
    await settle();
    expect(p.focused()).toBe('player-sources.copy-0-0');
    p.press('ok');
    await settle();
    const copy = p.playback.last();
    expect(copy).toMatchObject({ accountId: B, origin: { accountId: A, itemKey: ctx.itemKey } });
    // Its failure is the run's, which offers Spare's copy; that one fails too.
    await fail(p, copy);
    p.act(() => p.button(offer('Spare')).click());
    await fail(p, p.playback.last());
    expect(p.playback.state.get()).toMatchObject({ s: 'failed', ctx: { accountId: C } });
    await copyLink(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', copy);
    expect(p.playback.stop).toHaveBeenCalledWith('external');
    p.playback.play.mockClear();
    p.act(() => p.button(labelFor('retry')).click());
    // The panel words Backup's copy; Try again plays its origin, as the policy's Try again does.
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.playback.last()).toEqual(ctx);
  });
});

describe('with one saved account nothing new shows', () => {
  it('no source line, no Other sources in ⋯ More or on the panel, no offer', async () => {
    const s = await setup({ uiMode: 'desktop', accounts: [view(A, 1, 'Trial Monday')] });
    const { p } = s;
    const ctx = await film(s);
    expect(heading(p)).not.toContain('Trial Monday');
    expect(buttons(p)).not.toContain(playerEn['player.more']);
    await fail(p, ctx);
    expect(p.text()).not.toContain(playerEn['player.sources.looking']);
    expect(buttons(p)).not.toContain(playerEn['player.sources.choose']);
    expect(s.policy().state.get().s).toBe('idle');
  });
});

describe('in French (05 §4.11.7)', () => {
  it('the offers and the way to the sheet', async () => {
    const s = await setup({ locale: 'fr-FR', uiMode: 'touch' });
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    expect(plainButtons(p)).toContain(plain(playerFr['player.sources.offer']('Backup')));
    expect(buttons(p)).toContain(playerFr['player.sources.choose']);
  });
});

describe('a copy of the film’s card, chosen in Sources (CORE-20)', () => {
  const FILMS = filmList(4);
  const FILM_2 = FILMS[1] as ItemSummary;
  const FILM_3 = FILMS[2] as ItemSummary;
  const mine = contextOf(FILM_2);
  /** The account in use has it twice; Backup has it under an ID that is another film's here. */
  const mineIn4K = { ...contextOf({ ...FILM_2, id: '790', name: 'Film 2 4K' }), langHint: [] };
  const theirs = copyOf(FILM_2, B, 'exact', {
    id: FILM_3.id,
    name: 'Example Film 2',
    title: 'Example Film 2',
  });
  const CARD = {
    key: 'movie|film 2|2002',
    sources: [{ ...mine, langHint: [] }, mineIn4K, theirs],
  } as unknown as TitleCard; // only what the policy reads

  const libraryAt = (left: Readonly<Record<string, number>>): LibraryService =>
    ({
      resumeAt: (key: ItemKey) => left[key],
      progressOf: () => undefined,
      badges: writable({ get: () => ({ fav: false }) }),
    }) as unknown as LibraryService; // only what the player reads
  const page = defineScreen({
    createModel: (_ctx, params) => ({ id: params['id'], dispose: () => undefined }),
    View: ({ model }) => <h1>{`Page ${String(model.id)}`}</h1>,
  });
  const pages: FeatureModule = {
    id: 'pages',
    routes: ['/movie/:id', '/accounts/:id/replace'].map((pattern) => ({
      pattern,
      load: () => Promise.resolve(page),
    })),
  };

  /**
   * Two servers, each with its library: Film 3 left at 100 s here, Backup's copy at 750 s there.
   * `server`: Backup's; the first account's own for two subscriptions on one server.
   */
  const refused = writable<BusyRefusal | null>(null);
  /** The player opened on `opened`, asked for and not started yet. */
  async function open(
    card: TitleCard | null = CARD,
    opened: PlayContext = filmContextOf(FILMS, 1),
    server: LibraryKey = libraryOf(B),
    locale?: 'fr-FR',
  ): Promise<Setup> {
    const there = libraryAt({ [theirs.itemKey]: 750 });
    const lists = {
      library: { of: (key: LibraryKey) => (key === libraryOf(B) ? there : libraryAt({})) },
      languages: { of: () => ({}) },
    } as unknown as TogetherLists; // only what the player's page reads
    const s = await setup({
      ...(card === null ? {} : { card }),
      ...(locale === undefined ? {} : { locale }),
      player: {
        pages: [pages],
        busyRetry: refused,
        accounts: {
          pages: fakePages([
            { ...ACCOUNT, nickname: 'Trial Monday', catalogue: fakeCatalogue() },
            {
              id: B,
              libraryKey: server,
              nickname: 'Backup',
              catalogue: fakeCatalogue(),
              expiresAt: new Date(2026, 11, 7, 21, 40).getTime(),
            },
          ]),
          inUse: ACCOUNT,
        },
        services: {
          library: libraryAt({ [contextOf(FILM_3).itemKey]: 100 }),
          across: { load: () => Promise.resolve(lists), loaded: () => lists, missing: () => false },
        },
      },
    });
    await s.p.openContext(opened);
    return s;
  }
  /** `open`, and the film plays at 600 s. */
  async function start(...args: Parameters<typeof open>): Promise<Setup> {
    const s = await open(...args);
    plays(s.p, 600);
    return s;
  }
  function plays(p: Player, current: number): void {
    p.act(() => {
      p.playback.position.set({ current, duration: 6000 });
      p.playback.playing();
    });
  }
  async function openSheet(p: Player): Promise<void> {
    if (!p.shown()) p.press('up');
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    p.act(() => openSources());
    await settle();
  }
  /** Chooses the row of the sheet with this name. */
  async function choose(p: Player, name: string): Promise<void> {
    await openSheet(p);
    const row = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((each) =>
      plain(each.textContent ?? '').startsWith(name),
    );
    if (row === undefined) throw new Error(`no "${name}" row`);
    p.act(() => row.click());
    await settle();
  }
  /** The film plays to its end. */
  async function ends(p: Player): Promise<void> {
    await settle();
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
    p.act(() => p.playback.state.set({ s: 'idle' }));
  }
  /** `ctx` fails because its account has expired. */
  const expired = (p: Player, ctx: PlayContext): Promise<void> =>
    fail(p, ctx, appError('ACCOUNT_EXPIRED', 'play'));
  /** The same; then the panel's Replace details. */
  async function expires(p: Player, ctx: PlayContext): Promise<void> {
    await expired(p, ctx);
    p.act(() => p.button(labelFor('replace')).click());
  }
  /** Channel ▲, and the channel that it starts. */
  function zapped(p: Player): PlayContext {
    p.press('channelUp');
    p.act(() => p.clock.advance(400));
    const now = p.playback.state.get();
    if (now.s !== 'starting') throw new Error(`no zap (${now.s})`);
    return now.ctx;
  }
  /** The title and the source line, as the table shows them. */
  const line = (p: Player): string => plain(`${heading(p)}${sourceOf(p)}`);
  const last = (p: Player): PlayContext => p.playback.last();
  const chosenThere = { accountId: B, itemKey: theirs.itemKey };

  it('C6 the sheet: its own account’s other version right under it, then the others’, at once', async () => {
    const s = await start();
    s.finder.holding = true;
    await openSheet(s.p);
    const rows = [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] p')].map(
      (each) => plain(each.textContent ?? ''),
    );
    expect(rows.slice(rows.indexOf('Trial MondayPlaying'))).toEqual([
      'Trial MondayPlaying',
      'Film 2 4K',
      'Backup',
      'Example Film 2',
      'SpareLooking…',
      playerEn['player.sources.foot'],
    ]);
  });

  it('C15 once it plays it is the film on screen: its title, its account, Play again and Back', async () => {
    const { p } = await start();
    await choose(p, 'Example Film 2');
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 600 });
    expect(last(p).origin).toBeUndefined();
    // Until it shows a picture the screen is on the film before it.
    expect(line(p)).toBe('Film 2·, Backup');
    plays(p, 620);
    expect(line(p)).toBe('Example Film 2·, Backup');
    // To its end, then Play again.
    await ends(p);
    p.act(() => p.button(playerEn['player.again']).click());
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 0 });
    expect(last(p).origin).toBeUndefined();
    plays(p, 5);
    p.press('back');
    p.press('back');
    await settle();
    expect(heading(p)).toBe(`Page ${theirs.item.id}`);
    expect(p.writes[p.writes.length - 1]).toBe(
      `#/movie/${theirs.item.id}?acc=${encodeURIComponent(B)}`,
    );
  });

  it('C15 when it stops, Try again is its own, and the panel is about its account', async () => {
    const s = await start();
    const { p } = s;
    await s.policy().setMode('off');
    await choose(p, 'Example Film 2');
    plays(p, 620);
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
    const error = appError('ACCOUNT_EXPIRED', 'play');
    p.act(() => p.playback.state.set({ s: 'failed', ctx: last(p), error, external: [] }));
    await settle();
    p.act(() => p.button(labelFor('retry')).click());
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 620 });
    p.act(() => p.playback.state.set({ s: 'failed', ctx: last(p), error, external: [] }));
    await settle();
    p.act(() => p.button(labelFor('replace')).click());
    expect(p.writes[p.writes.length - 1]).toBe(`#/accounts/${B}/replace`);
  });

  it.each(['ask', 'off'] as const)(
    'C14 it shows no picture (%s): its failure, then Try again plays the film before it, where it was',
    async (mode) => {
      const s = await start();
      const { p } = s;
      await s.policy().setMode(mode);
      await choose(p, 'Example Film 2');
      await fail(p, last(p));
      expect(wall(p)).toContain('Film 2');
      expect(wall(p)).toContain('Backup');
      expect(p.focused()).toBe('retry');
      p.act(() => p.button(labelFor('retry')).click());
      await settle();
      expect(last(p)).toMatchObject({ accountId: A, itemKey: mine.itemKey, startAtSec: 600 });
      plays(p, 600);
      expect(line(p)).toBe('Film 2·, Trial Monday');
    },
  );

  it.each(['ask', 'off'] as const)(
    'C14 it shows no picture because its account has expired (%s): the panel is about that account',
    async (mode) => {
      const s = await start();
      await s.policy().setMode(mode);
      await choose(s.p, 'Example Film 2');
      await expires(s.p, last(s.p));
      expect(s.p.writes[s.p.writes.length - 1]).toBe(`#/accounts/${B}/replace`);
    },
  );

  describe('one chosen in another account whose account has expired: the panel gives that one’s date and its Replace details (CHORE-CARDS-18)', () => {
    /** The source line and the date are Backup's; then Replace details, and where it leads. */
    async function replaceDetails(p: Player, ctx = last(p)): Promise<string | undefined> {
      expect(ctx.accountId).toBe(B);
      await expired(p, ctx);
      expect(wall(p)).toContain('Backup');
      expect(p.text()).toContain('This account expired on Mon 7 Dec, 21:40.');
      p.act(() => p.button(labelFor('replace')).click());
      return p.writes[p.writes.length - 1];
    }
    const BACKUPS = `#/accounts/${B}/replace`;

    it.each(OTHER_SOURCES_MODES)('a film (%s)', async (mode) => {
      const s = await start();
      await s.policy().setMode(mode);
      await choose(s.p, 'Example Film 2');
      expect(await replaceDetails(s.p)).toBe(BACKUPS);
    });

    it.each(OTHER_SOURCES_MODES)('a channel (%s)', async (mode) => {
      const [one, two] = liveChannels(2) as [ItemSummary, ItemSummary];
      const s = await start(null, zapContextOf([one, two], 0));
      await s.policy().setMode(mode);
      s.finder.give(copyOf(one, B));
      await choose(s.p, one.title);
      expect(last(s.p)).toMatchObject({ accountId: B, origin: { accountId: A } });
      expect(await replaceDetails(s.p)).toBe(BACKUPS);
    });

    it.each(OTHER_SOURCES_MODES)(
      'its file’s format, not that of the film on screen (%s, CHORE-CARDS-20)',
      async (mode) => {
        const [film, , there] = CARD.sources as [AccountItem, AccountItem, AccountItem];
        const inMkv = { ...there, item: { ...there.item, container: 'mkv' } };
        const opened = filmContextOf(FILMS, 1);
        const s = await start(
          { ...CARD, sources: [film, inMkv] },
          {
            ...opened,
            item: { ...opened.item, container: 'mp4' },
          },
        );
        const { p } = s;
        await s.policy().setMode(mode);
        const unsupported = appError('FORMAT_UNSUPPORTED', 'play');
        const says = (format: string): string => `This video is ${format}, which this device`;
        await choose(p, 'Example Film 2');
        await fail(p, last(p), unsupported);
        expect(p.text()).toContain(says('MKV'));
        // Try again plays the film from before the choice: its own words then.
        p.act(() => p.button('Try here anyway').click());
        expect(last(p)).toMatchObject({ accountId: A, itemKey: mine.itemKey });
        await fail(p, last(p), unsupported);
        expect(p.text()).toContain(says('MP4'));
      },
    );

    it('a channel of that account in a grouped list, zapped to', async () => {
      const [one, two] = liveChannels(2) as [ItemSummary, ItemSummary];
      const opened = zapContextOf([one, two], 0);
      const entries = (opened.zapList?.entries ?? []).map((entry, i) => ({
        ...entry,
        accountId: i === 0 ? A : B,
      }));
      const zapList = { listId: 'category:200', entries, index: 0 };
      const s = await start(null, { ...opened, zapList });
      await s.policy().setMode('off');
      const ctx = zapped(s.p);
      expect(ctx.item.id).toBe(two.id);
      expect(await replaceDetails(s.p, ctx)).toBe(BACKUPS);
    });
  });

  it('C14 a busy account: "Trying again…" while its one retry waits', async () => {
    const { p } = await start();
    await choose(p, 'Example Film 2');
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'zap' }));
    p.act(() => p.playback.state.set({ s: 'starting', ctx: last(p), route: ROUTE, since: 0 }));
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
    expect(p.text()).toContain(playerEn['player.starting']);
    p.act(() => refused.set({ itemKey: theirs.itemKey }));
    expect(p.text()).toContain(playerEn['player.busy.retry']);
    p.act(() => p.playback.state.set({ s: 'starting', ctx: last(p), route: ROUTE, since: 0 }));
    expect(p.text()).toContain(playerEn['player.busy.retry']);
  });

  it('C16 Next film goes on in the same list, and Previous film is the copy again, each from its own account and library', async () => {
    const { p } = await start();
    await choose(p, 'Example Film 2');
    plays(p, 620);
    p.press('channelUp');
    p.act(() => p.clock.advance(400));
    // The same ID in the two servers: two films, two places.
    expect(last(p)).toMatchObject({ ...contextOf(FILM_3), startAtSec: 100 });
    plays(p, 101);
    p.press('channelDown');
    p.act(() => p.clock.advance(400));
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 750 });
    expect(last(p).origin).toBeUndefined();
  });

  it('C13 one that isn’t on its card plays in the film’s name, as before', async () => {
    const s = await start(null);
    const { p, finder } = s;
    finder.give(theirs);
    await choose(p, 'Example Film 2');
    expect(last(p).origin).toMatchObject({ accountId: A, itemKey: mine.itemKey });
    plays(p, 620);
    expect(line(p)).toBe('Film 2·, Backup');
    p.press('channelUp');
    p.act(() => p.clock.advance(400));
    expect(last(p)).toMatchObject({ ...contextOf(FILM_3), startAtSec: 100 });
    expect(last(p).zapList?.entries).toEqual(filmContextOf(FILMS, 1).zapList?.entries);
  });

  it('C12 the copy that follows it by itself is not the film on screen: Play again is the one chosen', async () => {
    const s = await start();
    const { p, finder } = s;
    await s.policy().setMode('auto');
    await choose(p, 'Example Film 2');
    plays(p, 620);
    finder.give(copyOf(FILM_2, C));
    await fail(p, last(p));
    expect(last(p)).toMatchObject({ accountId: C, origin: { itemKey: theirs.itemKey } });
    plays(p, 640);
    await settle();
    expect(line(p)).toBe('Example Film 2·, Spare');
    await ends(p);
    p.act(() => p.button(playerEn['player.again']).click());
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 0 });
  });

  describe('the account’s next copy, after one that doesn’t start (OD-26)', () => {
    /** The stream that the controller was asked for starts: its state, before any frame. */
    const starts = (p: Player): void =>
      p.act(() => p.playback.state.set({ s: 'starting', ctx: last(p), route: ROUTE, since: 0 }));
    const its4K = { accountId: A, itemKey: mineIn4K.itemKey };

    it.each([
      [undefined, playerEn, 'Trial Monday'],
      ['fr-FR', playerFr, 'Trial Monday'],
    ] as const)(
      'C24 C29 the words (%s): the offer, then the notice',
      async (locale, words, name) => {
        const s = await start(CARD, filmContextOf(FILMS, 1), libraryOf(B), locale);
        const { p, finder } = s;
        finder.give(theirs);
        finder.holding = true;
        await fail(p, last(p));
        // First of the offers, while the others are looked for.
        expect(p.text()).toContain(words['player.sources.looking']);
        expect(p.focused()).toBe('sources-more');
        finder.release();
        await settle();
        expect(plainButtons(p).filter((text) => text.length > 0)).toEqual(
          expect.arrayContaining([
            words['player.sources.version'],
            plain(words['player.sources.offer']('Backup')),
          ]),
        );
        p.press('up');
        expect(p.focused()).toBe('offer-0');
        p.press('ok');
        await settle();
        expect(last(p)).toMatchObject({ ...its4K, startAtSec: 600 });
        expect(last(p).origin).toBeUndefined();
        expect(p.text()).toContain(words['player.sources.version.next']);
        starts(p);
        plays(p, 620);
        await settle();
        expect(p.text()).toContain(words['player.sources.version.now']);
        expect(line(p)).toBe(`Film 2·, ${name}`);
        p.act(() => p.clock.advance(4_000));
        expect(p.text()).not.toContain(words['player.sources.version.now']);
      },
    );

    it('C24 its language isn’t stated: said under Ask me', async () => {
      const [first, second] = CARD.sources as [AccountItem, AccountItem];
      const { p } = await start({ ...CARD, sources: [{ ...first, langHint: ['fr'] }, second] });
      await fail(p, last(p));
      expect(buttons(p)).toContain(
        `${playerEn['player.sources.version']}${playerEn['player.sources.label.language']}`,
      );
    });

    it('C29 Switch automatically: it plays by itself, and it is the film on screen', async () => {
      const s = await start();
      const { p } = s;
      await s.policy().setMode('auto');
      await fail(p, last(p));
      expect(last(p)).toMatchObject(its4K);
      expect(p.text()).toContain(playerEn['player.sources.version.next']);
      starts(p);
      plays(p, 620);
      await settle();
      expect(p.text()).toContain(playerEn['player.sources.version.now']);
      await ends(p);
      p.act(() => p.button(playerEn['player.again']).click());
      expect(last(p)).toMatchObject({ ...its4K, startAtSec: 0 });
    });

    /** Switch automatically: the film fails, its next copy follows and fails too, for a cause of its own. */
    async function bothFail(s: Setup): Promise<void> {
      const { p, finder } = s;
      await s.policy().setMode('auto');
      finder.give(copyOf(FILM_2, C));
      await fail(p, last(p));
      expect(last(p)).toMatchObject(its4K);
      starts(p);
      const down = appError('PROVIDER_DOWN', 'play');
      p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
      p.act(() => p.playback.state.set({ s: 'failed', ctx: last(p), error: down, external: [] }));
      await settle();
    }

    it('C20 neither starts: the next one’s own words, Try again plays it, and Next film goes on from its place', async () => {
      const s = await open(CARD, { ...filmContextOf(FILMS, 1), startAtSec: 600 });
      const { p } = s;
      starts(p);
      await bothFail(s);
      // Another account's copy is tried in its place, under its own failure.
      expect(last(p)).toMatchObject({ accountId: C, origin: { itemKey: mineIn4K.itemKey } });
      expect(plainText(p)).toContain(plain(playerEn['player.sources.trying']('Spare')));
      await fail(p, last(p));
      expect(plainText(p)).toContain(plain(playerEn['player.sources.tried']('Spare')));
      p.act(() => p.button(labelFor('retry')).click());
      expect(last(p)).toMatchObject({ ...its4K, startAtSec: 600 });
      expect(last(p).origin).toBeUndefined();
      starts(p);
      plays(p, 601);
      expect(line(p)).toBe('Film 2·, Trial Monday');
      expect(p.text()).not.toContain('Starting');
      p.press('channelUp');
      p.act(() => p.clock.advance(400));
      expect(last(p)).toMatchObject(contextOf(FILM_3));
    });

    it('C20 the film had played: it stays the film on screen, with its own words, and Try again plays it', async () => {
      const s = await start();
      const { p } = s;
      await bothFail(s);
      expect(last(p)).toMatchObject({ accountId: C, origin: { itemKey: mine.itemKey } });
      expect(p.text()).not.toContain('The provider is having problems');
      await fail(p, last(p));
      p.act(() => p.button(labelFor('retry')).click());
      expect(last(p)).toMatchObject({ accountId: A, itemKey: mine.itemKey, startAtSec: 600 });
      expect(last(p).origin).toBeUndefined();
      starts(p);
      plays(p, 601);
      expect(p.text()).not.toContain('Starting');
    });
  });

  it('C16 Next film then Previous film while a copy chosen is still starting: it is the film on screen once it plays', async () => {
    const { p } = await start();
    await choose(p, 'Example Film 2');
    p.act(() => p.playback.state.set({ s: 'starting', ctx: last(p), route: ROUTE, since: 0 }));
    const asked = p.playback.play.mock.calls.length;
    p.press('channelUp');
    p.press('channelDown');
    p.act(() => p.clock.advance(400));
    // Never asked for again, nor lost.
    expect(p.playback.play.mock.calls).toHaveLength(asked);
    plays(p, 620);
    expect(line(p)).toBe('Example Film 2·, Backup');
    await ends(p);
    p.act(() => p.button(playerEn['player.again']).click());
    expect(last(p)).toMatchObject({ ...chosenThere, startAtSec: 0 });
  });

  describe('there and back within 400 ms: the film is as it was (CHORE-CARDS-20)', () => {
    const starts = (p: Player): void =>
      p.act(() => p.playback.state.set({ s: 'starting', ctx: last(p), route: ROUTE, since: 0 }));
    function thereAndBack(p: Player): void {
      p.press('channelUp');
      expect(line(p)).toContain('Film 3');
      p.press('channelDown');
      p.act(() => p.clock.advance(400));
    }

    it('its failure keeps what the other accounts offer, and the way to the sheet', async () => {
      const s = await start(null);
      const { p, finder } = s;
      finder.give(copyOf(FILM_2, B));
      await fail(p, last(p));
      const before = plainButtons(p);
      expect(before).toEqual(
        expect.arrayContaining([plain(offer('Backup')), playerEn['player.sources.choose']]),
      );
      thereAndBack(p);
      expect(plainButtons(p)).toEqual(before);
      p.act(() => p.button(offer('Backup')).click());
      expect(last(p)).toMatchObject({ accountId: B, origin: { itemKey: mine.itemKey } });
    });

    it('an offer chosen that fails after that: the others come back', async () => {
      const s = await start();
      const { p, finder } = s;
      finder.give(theirs);
      await fail(p, last(p));
      p.act(() => p.button(playerEn['player.sources.version']).click());
      await settle();
      starts(p);
      thereAndBack(p);
      expect(p.text()).toContain(playerEn['player.sources.version.next']);
      await fail(p, last(p));
      expect(plainButtons(p)).toContain(plain(offer('Backup')));
    });

    it.each(['still starting', 'playing already'])(
      'the film broke meanwhile, and its account’s next copy is %s: that one is on screen',
      async (now) => {
        const s = await start();
        const { p } = s;
        await s.policy().setMode('auto');
        p.press('channelUp');
        await fail(p, last(p));
        expect(last(p).itemKey).toBe(mineIn4K.itemKey);
        starts(p);
        if (now === 'playing already') plays(p, 620);
        p.press('channelDown');
        p.act(() => p.clock.advance(400));
        if (now === 'still starting') plays(p, 620);
        expect(p.text()).not.toContain(playerEn['player.starting']);
        await ends(p);
        p.act(() => p.button(playerEn['player.again']).click());
        expect(last(p)).toMatchObject({ accountId: A, itemKey: mineIn4K.itemKey, startAtSec: 0 });
      },
    );
  });

  // Two subscriptions on one server: a copy has the key of the source it takes the place of.
  describe('C13 two accounts on one server, no card: as before', () => {
    const onOneServer = (item: ItemSummary): SourceCandidate => ({
      ...copyOf(item, B),
      item,
      itemKey: contextOf(item).itemKey,
    });

    /** The film of the first account plays; then Backup's copy, chosen in Sources. */
    async function chosen(): Promise<Setup> {
      const s = await start(null, filmContextOf(FILMS, 1), ACCOUNT.libraryKey);
      await s.policy().setMode('off');
      s.finder.give(onOneServer(FILM_2));
      await choose(s.p, 'Film 2');
      expect(last(s.p)).toMatchObject({ accountId: B, itemKey: mine.itemKey, origin: mine });
      plays(s.p, 620);
      expect(line(s.p)).toBe('Film 2·, Backup');
      return s;
    }

    it('a film: Try again plays the first source, and its failure is about its own account', async () => {
      const { p } = await chosen();
      await fail(p, last(p));
      p.act(() => p.button(labelFor('retry')).click());
      expect(last(p)).toMatchObject({ accountId: A, itemKey: mine.itemKey });
      expect(last(p).origin).toBeUndefined();
      await expires(p, last(p));
      expect(p.writes[p.writes.length - 1]).toBe(`#/accounts/${A}/replace`);
    });

    it('a film played to its end: Play again plays the first source', async () => {
      const { p } = await chosen();
      await ends(p);
      p.act(() => p.button(playerEn['player.again']).click());
      expect(last(p)).toMatchObject({ accountId: A, itemKey: mine.itemKey, startAtSec: 0 });
      expect(last(p).origin).toBeUndefined();
    });

    it('a channel: after a zap, a failure is about the account the player was opened from', async () => {
      const LIST = liveChannels(2);
      const s = await start(null, zapContextOf(LIST, 0), ACCOUNT.libraryKey);
      const { p, finder } = s;
      await s.policy().setMode('off');
      finder.give(onOneServer(LIST[0] as ItemSummary));
      await choose(p, LIST[0]?.title ?? '');
      expect(last(p)).toMatchObject({ accountId: B, origin: { accountId: A } });
      plays(p, 0);
      await expires(p, zapped(p));
      expect(p.writes[p.writes.length - 1]).toBe(`#/accounts/${A}/replace`);
    });
  });

  it('C13 a channel of the grouped list, chosen in Sources and then zapped to: the same', async () => {
    const [one, two] = liveChannels(2) as [ItemSummary, ItemSummary];
    const copy = copyOf(one, B);
    const opened = zapContextOf([one, two, copy.item], 0);
    const entries = (opened.zapList?.entries ?? []).map((entry, i) =>
      i < 2 ? { ...entry, accountId: A } : { item: copy.item, itemKey: copy.itemKey, accountId: B },
    );
    const s = await start(null, {
      ...opened,
      zapList: { listId: 'category:200', entries, index: 0 },
    });
    const { p, finder } = s;
    await s.policy().setMode('off');
    finder.give(copy);
    await choose(p, one.title);
    plays(p, 0);
    expect(zapped(p)).toMatchObject({ accountId: A, item: { id: two.id } });
    plays(p, 0);
    expect(zapped(p)).toMatchObject({ accountId: B, itemKey: copy.itemKey });
    plays(p, 0);
    await expires(p, zapped(p));
    expect(p.writes[p.writes.length - 1]).toBe(`#/accounts/${A}/replace`);
  });
});

describe('an episode of the series’ card, chosen in Sources (CORE-20)', () => {
  const series = (id: string): ItemSummary => ({
    kind: 'series',
    id,
    name: 'Example Series',
    title: 'Example Series',
    categoryIds: ['300'],
  });
  const episodesOf = (seriesId: string) =>
    [1, 2].map((number) => ({
      id: `${seriesId}${String(number)}`,
      seriesId,
      season: 1,
      number,
      container: 'mkv',
    }));
  const first = (seriesId: string): ItemSummary => {
    const [episode] = episodesOf(seriesId);
    if (episode === undefined) throw new Error('no episode');
    return episodeItem(series(seriesId), episode);
  };
  const catalogueWith = (seriesId: string) =>
    Object.assign(fakeCatalogue(), {
      seriesDetail: vi.fn(() =>
        Promise.resolve(
          cached({
            id: seriesId,
            seasons: [{ number: 1 }],
            episodes: episodesOf(seriesId),
            fetchedAt: 1,
          }),
        ),
      ),
    });

  it('C10 its next episode is its own account’s', async () => {
    const [here, there] = [catalogueWith('70'), catalogueWith('80')];
    const seriesKey = (id: AccountId, library: LibraryKey, seriesId: string) => ({
      accountId: id,
      item: series(seriesId),
      itemKey: itemKeyOf(library, 'series', seriesId),
      langHint: [],
    });
    const s = await setup({
      card: {
        key: 'series|example series',
        sources: [seriesKey(A, ACCOUNT.libraryKey, '70'), seriesKey(B, libraryOf(B), '80')],
      } as unknown as TitleCard, // only what the policy reads
      player: {
        accounts: {
          pages: fakePages([
            { ...ACCOUNT, nickname: 'Trial Monday', catalogue: here },
            { id: B, libraryKey: libraryOf(B), nickname: 'Backup', catalogue: there },
          ]),
          inUse: ACCOUNT,
        },
        services: { catalogue: here },
      },
    });
    const { p, finder } = s;
    finder.give({ ...copyOf(first('80'), B, 'exact', { id: '801' }), seriesId: '80' });
    await p.openContext({ ...contextOf(first('70')), seriesId: '70' });
    p.act(() => p.playback.playing());
    await settle();
    p.act(() => p.button(playerEn['player.more']).click());
    p.act(() => openSources());
    await settle();
    // The focus is on the first copy.
    p.press('ok');
    await settle();
    expect(p.playback.last()).toMatchObject({ accountId: B, item: { id: '801' }, seriesId: '80' });
    expect(p.playback.last().origin).toBeUndefined();
    expect(there.seriesDetail).not.toHaveBeenCalled();
    p.act(() => p.playback.playing());
    await settle();
    here.seriesDetail.mockClear();
    p.act(() => p.button(playerEn['player.next']).click());
    await settle();
    expect(p.playback.last()).toMatchObject({
      accountId: B,
      item: { id: '802' },
      itemKey: itemKeyOf(libraryOf(B), 'episode', '802'),
      seriesId: '80',
    });
    expect(here.seriesDetail).not.toHaveBeenCalled();
  });
});
