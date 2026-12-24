// Other sources in the player (US-65; 05 §4.11.7), in the real shell and focus engine over the
// stand-in controller, a manual Clock and PLY-28's real policy (its finder a stand-in): the failure
// panel's offers ("Looking…", the offers labelled, "Trying “‹nickname›”…", "Not in your other
// accounts", "Also tried: …", Other sources…), which never take the focus; the notice and the
// source line once a copy plays; Try again plays the first source; the sheet from ⋯ More and from
// the panel; a zap or Back cancels; with one saved account nothing new shows. French words too.
// Placeholders only (AGENTS.md rule 2): accounts "Trial Monday", "Backup" and "Spare" on
// provider.example.
import {
  createOtherSources,
  lineOf,
  listWith,
  type AccountSearch,
  type AccountView,
  type FindOpts,
  type FindOrigin,
  type FindRun,
  type OtherSourcesHandle,
  type SourceCandidate,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ItemSummary,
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
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import {
  contextOf,
  FILM,
  handOver,
  HOME_TITLE,
  liveChannels,
  settle,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type FakePlayback,
  type Player,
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

/** Account `id`'s copy of `item` (its own port on provider.example), at `level`. */
function copyOf(
  item: ItemSummary,
  id: AccountId,
  level: SourceCandidate['level'] = 'exact',
  extra: Partial<ItemSummary> = {},
): SourceCandidate {
  const library = libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: 'provider.example',
      port: 9000 + parseInt(id.slice(-2), 16),
    }),
  );
  const copy: ItemSummary = { ...item, id: `${item.id}-${id.slice(-1)}`, ...extra };
  return {
    accountId: id,
    item: copy,
    itemKey: itemKeyOf(library, item.kind, copy.id),
    level,
    langHint: ['fr'],
  };
}

/** The finder's stand-in: each account's answer, at once or when the test lets it go. */
class Finder {
  readonly answers = new Map<AccountId, AccountSearch>();
  readonly signals: AbortSignal[] = [];
  holding = false;
  private held: (() => void)[] = [];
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

  find(origin: FindOrigin, opts: FindOpts & { readonly signal?: AbortSignal }): FindRun {
    if (opts.signal !== undefined) this.signals.push(opts.signal);
    const ids = this.order().filter(
      (id) => id !== origin.accountId && !(opts.exclude ?? []).includes(id),
    );
    const rows = ids.map(
      (id): AccountSearch => this.answers.get(id) ?? { state: 'not-found', accountId: id },
    );
    const results = writable<readonly AccountSearch[]>(
      ids.map((id) => ({ state: 'looking', accountId: id })),
    );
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
  } = {},
): Promise<Setup> {
  const accounts = writable<readonly AccountView[]>(options.accounts ?? THREE);
  const finder = new Finder(() => accounts.get().map((one) => one.id));
  let made: OtherSourcesHandle | null = null;
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'tv',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    sources: (playback, clock) => {
      const policy = createOtherSources({
        playback,
        intents: countIntents(playback),
        finder,
        accounts,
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
      };
    },
  });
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

/** The controller gives up on `ctx`: the release, then `failed`; the policy's turn settles. */
async function fail(p: Player, ctx: PlayContext): Promise<void> {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error: FAILED, external: [] }));
  await settle();
}

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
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
    expect(plainButtons(p)).toContain(playerEn['player.sources.more']);
    // The panel's first action keeps the focus while the offers arrive.
    expect(p.focused()).toBe('retry');
    finder.release();
    await settle();
    expect(p.text()).not.toContain(playerEn['player.sources.looking']);
    const shown = plainButtons(p);
    const backup = shown.indexOf(plain(offer('Backup')));
    const spare = shown.indexOf(
      `${plain(offer('Spare'))} · ${playerEn['player.sources.label.year']}`,
    );
    expect(backup).toBeGreaterThan(-1);
    expect(spare).toBeGreaterThan(backup);
    expect(shown.indexOf(playerEn['player.sources.more'])).toBeGreaterThan(spare);
    expect(p.focused()).toBe('retry');
    // Down from the actions reaches the first offer, then Other sources…, then back up.
    p.press('down');
    expect(p.focused()).toBe('offer-0');
    p.press('right');
    expect(p.focused()).toBe('offer-1');
    p.press('down');
    expect(p.focused()).toBe('sources-more');
    p.press('up');
    p.press('up');
    expect(p.focused()).toBe('retry');
  });

  it('an offer plays its copy: "Trying…", then the notice for 4 s and the source line', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    // Two saved accounts or more: the top bar names the account in use.
    expect(plain(heading(p))).toContain('Trial Monday');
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
    expect(plain(heading(p))).toContain('Backup');
    expect(p.slider()).not.toBeNull();
    p.act(() => p.clock.advance(4_000));
    expect(plainText(p)).not.toContain(plain(playerEn['player.sources.notice']('Backup')));
    expect(plain(heading(p))).toContain('Backup');
  });

  it('by keys on TV: OK on an offer, then the copy plays with the focus on the seek bar', async () => {
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(FILM, B));
    const ctx = await film(s);
    await fail(p, ctx);
    p.press('down');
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
    expect(buttons(s.p)).toContain(playerEn['player.sources.more']);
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
    expect(buttons(p)).toContain(playerEn['player.sources.more']);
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
    expect(p.focused()).toBe('retry');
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

  it("a live copy plays with the focus moved into the channel's bottom row: it stays", async () => {
    const LIST = liveChannels(4);
    const s = await setup();
    const { p, finder } = s;
    finder.give(copyOf(LIST[1] ?? FILM, B));
    await s.policy().setMode('auto');
    const ctx = await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    await fail(p, ctx);
    expect(p.playback.last().accountId).toBe(B);
    // Down from the panel's actions: Other sources…, then the row's ▼ (US-51c).
    p.press('down');
    expect(p.focused()).toBe('sources-more');
    p.press('down');
    expect(p.focused()).toBe('channel-down');
    p.act(() => p.playback.playing());
    await settle();
    expect(p.focused()).toBe('channel-down');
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
    p.act(() => p.button(playerEn['player.sources.title']).click());
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    const words = plain(sheet?.textContent ?? '');
    expect(words).toContain(playerEn['player.sources.title']);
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
    p.act(() => p.button(playerEn['player.sources.title']).click());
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
    // Nothing found: Down from the panel's actions reaches Other sources…, then ⋯ More in the
    // failed film's row (CHORE-PLAYER-13), and stays there; Back goes up to the panel.
    p.press('down');
    expect(p.focused()).toBe('sources-more');
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('retry');
    p.press('down');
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
    p.press('down');
    p.press('down');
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

describe('⋯ More under a failure (CHORE-PLAYER-13)', () => {
  const COPY = streamLinkEn['link.copy'];
  const source = {
    url: 'http://provider.example:8080/movie/USER/PASS/92002.mkv',
    mode: 'vod',
    container: 'mkv',
  } as const;
  const menuItems = (): string[] =>
    [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent ?? '');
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
    expect(buttons(p)).not.toContain(playerEn['player.sources.more']);
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    expect(menuItems()).toEqual([playerEn['player.sources.title']]);
    p.act(() => anywhere(playerEn['player.sources.title']).click());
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
    expect(menuItems()).toEqual([COPY, playerEn['player.sources.title']]);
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
    expect(buttons(p)).not.toContain(playerEn['player.sources.more']);
    // Nothing for the sheet to list now: ⋯ More holds the link alone.
    p.act(() => p.button(playerEn['player.more']).click());
    await settle();
    expect(menuItems()).toEqual([COPY]);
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
    p.act(() => p.button(playerEn['player.sources.title']).click());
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
    expect(buttons(p)).not.toContain(playerEn['player.sources.more']);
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
    expect(buttons(p)).toContain(playerFr['player.sources.more']);
  });
});
