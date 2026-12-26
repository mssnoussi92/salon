// A channel in the player with everything that the live table shows (UI-18): a category of channels, a
// library, two or more accounts, and programmes that come when the test says so. Placeholders only.
import { lineOf, listWith, type AccountView } from '@salon/core/app';
import {
  accountIdFromBytes,
  type AccountId,
  type Category,
  type ItemSummary,
  type Programme,
} from '@salon/core/domain';
import { writable, type PlaybackTracks, type UiMode } from '@salon/core/ports';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import {
  ACCOUNT,
  cached,
  fakeCatalogue,
  fakeLanguages,
  fakeLibraryStore,
  testLibrary,
} from '../live/test-support.tsx';
import {
  contextOf,
  FILM,
  liveChannels,
  manualClock,
  startPlayer,
  zapContextOf,
  type Player,
} from './test-support.tsx';

const HOUR = 3_600_000;

/** Two sounds and one subtitle: keys on touch, rows of the options sheet on the laptop. */
export const TRACKS: PlaybackTracks = {
  audio: [
    {
      id: 'audio-0',
      kind: 'audio',
      lang: 'fr',
      trackLang: 'fr',
      label: 'Français',
      isDefault: true,
    },
    {
      id: 'audio-1',
      kind: 'audio',
      lang: 'ar',
      trackLang: 'ar',
      label: 'العربية',
      isDefault: false,
    },
  ],
  text: [{ id: 'text-0', kind: 'text', lang: 'ar', trackLang: 'ar' }],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

const accountView = (id: AccountId, order: number, nickname: string): AccountView => ({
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
});

const category = (id: string, name: string, order: number): Category => ({
  kind: 'live',
  id,
  name,
  order,
  adult: false,
  langTags: [],
});

export interface LiveScene {
  readonly mode: UiMode;
  readonly size: readonly [number, number];
  readonly locale?: 'en-GB' | 'fr-FR';
  /** The saved accounts' names. Default: one. */
  readonly accounts?: readonly string[];
  readonly channels?: readonly ItemSummary[];
  /** Another app or the stream's link, as the device offers them. */
  readonly externals?: readonly ('copy-link' | 'android-intent')[];
  /** Told each time the accounts are asked for the channel (Sources). */
  readonly asked?: () => void;
}

/** Channel 14 of 11 to 30, handed over by Live TV; it starts. */
export async function openLive(scene: LiveScene): Promise<Player> {
  const { mode, size, accounts = ['Example A'] } = scene;
  const channels = scene.channels ?? liveChannels(20);
  await browser.viewport(size[0], size[1]);
  document.documentElement.setAttribute('data-ui', mode);
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(
    cached([category('200', 'Example Sport', 0), category('201', 'Example News', 1)]),
  );
  catalogue.items.mockImplementation((_kind, id) =>
    Promise.resolve(
      cached(
        id === '200'
          ? [...channels]
          : liveChannels(8).map((item) => ({ ...item, id: `9${item.id}`, categoryIds: [id] })),
      ),
    ),
  );
  const views = accounts.map((name, i) =>
    accountView(
      i === 0 ? contextOf(FILM).accountId : accountIdFromBytes(new Array<number>(16).fill(7 + i)),
      i + 1,
      name,
    ),
  );
  const library = testLibrary(
    fakeLibraryStore(),
    writable(ACCOUNT),
    fakeLanguages().service,
    manualClock(),
  );
  const p = await startPlayer({
    uiMode: mode,
    locale: scene.locale ?? 'en-GB',
    services: { catalogue, library },
    sources: () => ({
      state: writable({ s: 'idle' }),
      notice: writable(null),
      accounts: writable(views),
      lineOf,
      listWith,
      list: () => {
        scene.asked?.();
        return null;
      },
      choose: () => Promise.resolve(),
      retryOrigin: () => Promise.resolve(),
      leave: () => undefined,
      nextElsewhere: () => Promise.resolve(null),
    }),
  });
  if (scene.externals !== undefined) p.playback.externalOptions.mockReturnValue(scene.externals);
  // Half past eight in the evening, in the test's own time zone.
  const evening = new Date(1970, 0, 2, 20, 30).getTime();
  p.clock.advance(evening);
  await p.openContext(zapContextOf(channels, 3));
  await atRest();
  return p;
}

/** The provider's answer for the channel on screen: a programme of 90 min that began 30 min ago. */
export function answer(p: Player, title = 'The Match, live', next = 'After the match'): void {
  const banner = p.playback.banner.get();
  if (banner === null) throw new Error('no channel on screen');
  const at = p.clock.now();
  const programme = (name: string, from: number, hours: number): Programme => ({
    channelId: 'epg-14',
    title: name,
    start: at + from * HOUR,
    end: at + (from + hours) * HOUR,
  });
  p.act(() =>
    p.playback.banner.set({
      ...banner,
      nowNext: [
        programme(title, -0.5, 1.5),
        programme(next, 1, 0.5),
        programme('Example News at Night', 1.5, 1),
        programme('Example Film', 2.5, 2),
      ],
    }),
  );
}

/** The channel plays, its programmes known, its controls shown. */
export async function playingLive(scene: LiveScene): Promise<Player> {
  const p = await openLive(scene);
  p.act(() => p.playback.playing());
  answer(p);
  await atRest();
  return p;
}
