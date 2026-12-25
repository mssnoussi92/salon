// Playback → When a stream fails (US-66 AC1, AC3; 05 §4.12.4; ADR-0020 §3.1) by keys, mouse and
// touch in the three UI modes, in English and French. happy-dom, the real shell, focus engine, kit
// and UI mode; the policy's setting faked, then the real policy (PLY-28's `createOtherSources`)
// over an in-memory `salon-library`, so the choice made here is the one the policy reads.
import {
  createOtherSources,
  LIBRARY_STORES,
  OTHER_SOURCES_SETTING,
  type AccountView,
  type OtherSourcesHandle,
} from '@salon/core/app';
import type { Db, Logger, PlaybackState } from '@salon/core/ports';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { account, fakeAccounts } from '../accounts/test-support.tsx';
import {
  fakeOtherSources,
  settle,
  startSettings,
  stopSettings,
  stubPage,
  sync,
} from './test-support.tsx';

const policies: OtherSourcesHandle[] = [];

afterEach(() => {
  stopSettings();
  for (const policy of policies.splice(0)) policy.dispose();
});

const radios = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
];

const radio = (name: string): HTMLButtonElement => {
  const found = radios().find((r) => accessibleName(r) === name);
  if (found === undefined) throw new Error(`no "${name}" choice`);
  return found;
};

/** What `aria-labelledby` and `aria-describedby` point at. */
const textOf = (ids: string | null): string =>
  (ids ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

const accessibleName = (element: Element): string =>
  textOf(element.getAttribute('aria-labelledby'));

const checked = (): string[] =>
  radios()
    .filter((r) => r.getAttribute('aria-checked') === 'true')
    .map(accessibleName);

const paneTitle = (): string | undefined =>
  document.querySelector('section h2')?.textContent ?? undefined;

/** Audio and subtitles' page (US-44a), so Playback has its second row. */
const tracks = () => ({ tracks: stubPage('Audio and subtitles page') });

describe('When a stream fails on TV (05 §4.12.4: a radio group in the Playback pane)', () => {
  it('shows the three choices with their help lines, Ask me chosen, named and described', async () => {
    const s = await startSettings({
      uiMode: 'tv',
      otherSources: fakeOtherSources(),
      pages: tracks(),
    });
    // The pane shows the section in focus: Playback, after Accounts.
    s.press('down');
    const group = document.querySelector('[role="radiogroup"]');
    expect(group).not.toBeNull();
    expect(accessibleName(group as Element)).toBe('When a stream fails');
    expect(radios().map(accessibleName)).toEqual(['Switch automatically', 'Ask me', 'Do nothing']);
    expect(radios().map((r) => textOf(r.getAttribute('aria-describedby')))).toEqual([
      'Salon plays a sure copy from another of your accounts. It may take a connection another screen is using.',
      'Salon finds copies in your other accounts and lets you choose.',
      'Salon shows what went wrong and looks nowhere else.',
    ]);
    expect(checked()).toEqual(['Ask me']);
  });

  it('Right lands on the choice made; Up and Down walk the rows; OK chooses at once and says so', async () => {
    const sources = fakeOtherSources();
    const s = await startSettings({ uiMode: 'tv', otherSources: sources, pages: tracks() });
    s.press('down');
    expect(paneTitle()).toBe('Playback');
    s.press('right');
    expect(s.focused()).toBe('row.other-sources.ask');
    expect(s.active()).toBe(radio('Ask me'));
    s.press('up');
    expect(s.focused()).toBe('row.other-sources.auto');
    s.press('ok');
    expect(sources.calls).toHaveBeenCalledExactlyOnceWith('auto');
    expect(sources.setting.mode.get()).toBe('auto');
    expect(checked()).toEqual(['Switch automatically']);
    // The focus stays on the row chosen; the toast confirms once the choice is kept.
    expect(s.focused()).toBe('row.other-sources.auto');
    await settle();
    expect(s.toasts()).toEqual(['When a stream fails: Switch automatically']);
    // No wrapping at the top; Down walks on to Audio and subtitles, Up comes back to Do nothing.
    s.press('up');
    expect(s.focused()).toBe('row.other-sources.auto');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('row.other-sources.off');
    s.press('down');
    expect(s.focused()).toBe('row.tracks');
    s.press('up');
    expect(s.focused()).toBe('row.other-sources.off');
    // OK on the choice made changes nothing and says nothing more.
    s.press('up');
    s.press('up');
    s.press('ok');
    expect(sources.calls.mock.calls).toEqual([['auto']]);
  });

  it('Back from the group returns to the sections; coming back lands on the choice made', async () => {
    const s = await startSettings({
      uiMode: 'tv',
      otherSources: fakeOtherSources(undefined, 'off'),
      pages: tracks(),
    });
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.other-sources.off');
    expect(s.press('back')).toBe(true);
    expect(s.focused()).toBe('section.playback');
    s.press('right');
    expect(s.focused()).toBe('row.other-sources.off');
  });

  it('a failed write puts the old choice back and says so', async () => {
    const sources = fakeOtherSources();
    sources.failing = true;
    const s = await startSettings({ uiMode: 'tv', otherSources: sources });
    s.press('down');
    s.press('right');
    s.press('down');
    s.press('ok');
    await settle();
    expect(sources.calls).toHaveBeenCalledWith('off');
    expect(checked()).toEqual(['Ask me']);
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });

  it('in French, in 05 §4.12.4’s words', async () => {
    const s = await startSettings({
      uiMode: 'tv',
      locale: 'fr-FR',
      otherSources: fakeOtherSources(),
    });
    s.press('down');
    expect(paneTitle()).toBe('Lecture');
    expect(accessibleName(document.querySelector('[role="radiogroup"]') as Element)).toBe(
      'Quand une lecture échoue',
    );
    expect(radios().map(accessibleName)).toEqual([
      'Changer automatiquement',
      'Me demander',
      'Ne rien faire',
    ]);
    expect(textOf(radio('Changer automatiquement').getAttribute('aria-describedby'))).toBe(
      'Salon lit une copie sûre depuis un autre de vos comptes. Elle peut prendre une connexion qu’un autre écran utilise.',
    );
    s.press('right');
    s.press('down');
    s.press('ok');
    await settle();
    expect(s.toasts()).toEqual(['Quand une lecture échoue : Ne rien faire']);
  });
});

describe('When a stream fails with one saved account (US-66 AC3)', () => {
  it('is not shown: Playback has Audio and subtitles alone', async () => {
    const one = fakeOtherSources(fakeAccounts([account(1, { isActive: true })]));
    const s = await startSettings({ uiMode: 'tv', otherSources: one, pages: tracks() });
    s.press('down');
    expect(paneTitle()).toBe('Playback');
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
    s.press('right');
    expect(s.focused()).toBe('row.tracks');
  });
});

describe('When a stream fails by mouse and touch', () => {
  it('desktop: a click chooses', async () => {
    const sources = fakeOtherSources();
    const s = await startSettings({ uiMode: 'desktop', otherSources: sources });
    sync(() => s.button('Playback').click());
    sync(() => radio('Do nothing').click());
    expect(sources.setting.mode.get()).toBe('off');
    expect(checked()).toEqual(['Do nothing']);
    await settle();
    expect(s.toasts()).toEqual(['When a stream fails: Do nothing']);
  });

  it('touch: the group under Playback in the grouped list; a tap chooses', async () => {
    const sources = fakeOtherSources();
    const s = await startSettings({ uiMode: 'touch', otherSources: sources, pages: tracks() });
    const titles = [...document.querySelectorAll('section h2')].map((h) => h.textContent);
    expect(titles).toContain('Playback');
    const playback = [...document.querySelectorAll('section')].find(
      (section) => section.querySelector('h2')?.textContent === 'Playback',
    );
    expect(playback?.querySelector('[role="radiogroup"]')).not.toBeNull();
    // The group comes before Audio and subtitles (05 §4.12).
    const words = playback?.textContent ?? '';
    expect(words.indexOf('When a stream fails')).toBeLessThan(words.indexOf('Audio and subtitles'));
    sync(() => radio('Switch automatically').click());
    expect(sources.setting.mode.get()).toBe('auto');
    await settle();
    expect(s.toasts()).toEqual(['When a stream fails: Switch automatically']);
  });

  it('keeps the focus on the choice when the layout changes (a switch to touch and back)', async () => {
    const s = await startSettings({ uiMode: 'desktop', otherSources: fakeOtherSources() });
    s.press('down');
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('row.other-sources.off');
    sync(() => void s.ui.choose('touch'));
    expect(document.querySelector('nav')).toBeNull();
    expect(s.focused()).toBe('row.other-sources.off');
    sync(() => void s.ui.choose('auto'));
    expect(paneTitle()).toBe('Playback');
    expect(s.focused()).toBe('row.other-sources.off');
  });
});

describe('the choice is the policy’s (PLY-28 playback.otherSources)', () => {
  /** `salon-library`'s settings store in memory, keyed `<store>/<key>`. */
  function memoryDb() {
    const rows = new Map<string, unknown>();
    const db: Pick<Db, 'get' | 'put'> = {
      get: <T,>(store: string, key: unknown) =>
        Promise.resolve(rows.get(`${store}/${String(key)}`) as T | undefined),
      put: <T,>(store: string, value: T) => {
        rows.set(`${store}/${(value as { readonly key: string }).key}`, value);
        return Promise.resolve();
      },
    };
    return { rows, db: db as Db };
  }

  const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };

  /** The real policy with nothing playing: Settings uses its setting only. */
  function policyOver(db: Db, accounts = fakeAccounts([account(1), account(2)])) {
    const policy = createOtherSources({
      playback: {
        state: writable<PlaybackState>({ s: 'idle' }),
        position: writable({ current: 0 }),
        play: () => Promise.resolve(),
      },
      intents: writable(0),
      finder: {
        find: () => {
          throw new Error('Settings looks for nothing');
        },
      },
      accounts: writable<readonly AccountView[]>([]),
      db,
      clock: { now: () => 1_766_000_000_000, monotonic: () => 0, after: () => () => undefined },
      log: silent,
    });
    policies.push(policy);
    return { policy, accounts };
  }

  it('a choice made in Settings is stored and read by a new policy (a reload)', async () => {
    const memory = memoryDb();
    const { policy, accounts } = policyOver(memory.db);
    await policy.load();
    const s = await startSettings({
      uiMode: 'tv',
      otherSources: { setting: policy, accounts },
    });
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.other-sources.auto');
    s.press('down');
    s.press('ok');
    expect(policy.mode.get()).toBe('ask');
    await settle();
    expect(memory.rows.get(`${LIBRARY_STORES.settings}/${OTHER_SOURCES_SETTING}`)).toEqual({
      key: 'playback.otherSources',
      value: 'ask',
      updatedAt: 1_766_000_000_000,
    });
    const after = policyOver(memory.db).policy;
    expect(after.mode.get()).toBe('auto');
    await after.load();
    expect(after.mode.get()).toBe('ask');
  });

  it('Settings shows what the policy read', async () => {
    const memory = memoryDb();
    memory.rows.set(`${LIBRARY_STORES.settings}/${OTHER_SOURCES_SETTING}`, {
      key: OTHER_SOURCES_SETTING,
      value: 'off',
      updatedAt: 0,
    });
    const { policy, accounts } = policyOver(memory.db);
    await policy.load();
    const s = await startSettings({ uiMode: 'tv', otherSources: { setting: policy, accounts } });
    s.press('down');
    expect(checked()).toEqual(['Do nothing']);
  });
});
