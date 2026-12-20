// The web ExternalPlayerPort (US-45a, US-45d; core/app/playback DESIGN.md §11): what each device
// family is offered from the capability table, and `open`, which hands an Android browser's stream
// to another app through an `intent:` URL. A stand-in page records where it would go (a test never
// leaves its page); the clock is manual. Placeholder URLs only.
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  writable,
  type Clock,
  type DeviceFamily,
  type ExternalMedia,
  type Lifecycle,
  type LifecycleEvent,
  type PlaybackSource,
} from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { manualClock, type ManualClock } from '../db/test-support.ts';
import {
  browserPage,
  createWebExternalPlayer,
  HINT_AFTER_MS,
  type ExternalPage,
} from './web-external-player.ts';

type FakeLifecycle = Lifecycle & { fire(event: LifecycleEvent): void; listeners(): number };

/** A Lifecycle whose events the test fires; it counts its listeners. */
function fakeLifecycle(): FakeLifecycle {
  let listeners: readonly { readonly event: LifecycleEvent; readonly fn: () => void }[] = [];
  return {
    online: writable(true),
    on(event, fn) {
      const entry = { event, fn };
      listeners = [...listeners, entry];
      return () => {
        listeners = listeners.filter((l) => l !== entry);
      };
    },
    fire(event) {
      for (const l of listeners) if (l.event === event) l.fn();
    },
    listeners: () => listeners.length,
  };
}

type FakePage = ExternalPage & { readonly went: string[] };

/** A page that records where it was sent, never going. */
function fakePage(activated?: boolean): FakePage {
  const went: string[] = [];
  return {
    went,
    here: () => 'http://192.0.2.10:8080/#/movie/42',
    activated: () => activated,
    go: (url) => {
      went.push(url);
    },
  };
}

interface Rig {
  readonly clock: ManualClock;
  readonly lifecycle: FakeLifecycle;
  readonly page: FakePage;
}

function rig(activated?: boolean): Rig {
  return { clock: manualClock(), lifecycle: fakeLifecycle(), page: fakePage(activated) };
}

function portFor(
  family: DeviceFamily,
  parts: {
    readonly clock?: Clock;
    readonly lifecycle?: Lifecycle;
    readonly page?: ExternalPage;
  } = {},
) {
  const engine = { name: 'chromium' as const, major: 120 };
  return createWebExternalPlayer({
    profile: capabilityProfileFor({ family, engine }, CAPABILITY_TABLE),
    engineMajor: engine.major,
    clock: parts.clock ?? manualClock(),
    lifecycle: parts.lifecycle ?? fakeLifecycle(),
    page: parts.page ?? fakePage(),
  });
}

const LIVE: ExternalMedia = { mode: 'live', container: 'm3u8' };
const media = (container: string): ExternalMedia => ({ mode: 'vod', container });

const AVI: PlaybackSource = {
  url: 'http://provider.example:8080/movie/USER/PASS/42.avi',
  mode: 'vod',
  container: 'avi',
};

/** Lets the port's promise settle. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('createWebExternalPlayer: the options (US-45a, US-45d)', () => {
  it('desktop: Copy stream link for live, a film of any container and one with no container', () => {
    for (const family of ['desktop-chromium', 'desktop-firefox', 'desktop-safari'] as const) {
      const port = portFor(family);
      for (const item of [LIVE, media('mp4'), media('mkv'), media('avi'), media('ts'), media('')]) {
        expect(port.options(item), `${family} ${item.mode} ${item.container}`).toEqual([
          'copy-link',
        ]);
      }
    }
  });

  it('a container is matched in any case, as the table writes it', () => {
    expect(portFor('desktop-chromium').options(media('AVI'))).toEqual(['copy-link']);
    expect(portFor('android-browser').options(media('AVI'))).toEqual(['android-intent']);
  });

  it('an Android phone or tablet, and a TV’s browser: Open in another app for every item', () => {
    for (const family of ['android-browser', 'android-tv-browser'] as const) {
      const port = portFor(family);
      for (const item of [LIVE, media('mp4'), media('mkv'), media('avi'), media('ts'), media('')]) {
        expect(port.options(item), `${family} ${item.mode} ${item.container}`).toEqual([
          'android-intent',
        ]);
      }
    }
  });

  it('the iPhone, the CHiQ launcher, the APK and the LG: nothing yet (US-45b, US-45c, DIST-01)', () => {
    const families: readonly DeviceFamily[] = [
      'ios-safari',
      'ios-standalone',
      'android-launcher',
      'android-apk',
      'lg-webos-browser',
      'lg-webos-app',
    ];
    for (const family of families) {
      const port = portFor(family);
      for (const item of [LIVE, media('mp4'), media('mkv'), media('avi')]) {
        expect(port.options(item), `${family} ${item.container}`).toEqual([]);
      }
    }
  });

  it('a kind is listed once even where a rule names it twice', () => {
    const profile = capabilityProfileFor(
      { family: 'android-browser', engine: { name: 'chromium', major: 120 } },
      CAPABILITY_TABLE,
    );
    const twice = { via: 'external', external: 'android-intent', confidence: 'unknown' } as const;
    const port = createWebExternalPlayer({
      profile: { ...profile, rules: [{ when: {}, routes: [twice, twice] }] },
      engineMajor: 120,
      clock: manualClock(),
      lifecycle: fakeLifecycle(),
      page: fakePage(),
    });
    expect(port.options(media('mp4'))).toEqual(['android-intent']);
  });

  it('a profile with no matching rule offers nothing', () => {
    const profile = capabilityProfileFor(
      { family: 'desktop-chromium', engine: { name: 'chromium', major: 120 } },
      CAPABILITY_TABLE,
    );
    const port = createWebExternalPlayer({
      profile: { ...profile, rules: [] },
      engineMajor: 120,
      clock: manualClock(),
      lifecycle: fakeLifecycle(),
      page: fakePage(),
    });
    expect(port.options(media('mp4'))).toEqual([]);
  });
});

describe('createWebExternalPlayer: open (US-45d; PRD US-45 AC1, AC2)', () => {
  it('an Android browser goes to the stream’s intent: URL once, with Salon as the fallback', async () => {
    const r = rig(true);
    const opened = portFor('android-browser', r).open('android-intent', AVI, { title: 'Film' });
    expect(r.page.went).toHaveLength(1);
    const [intent = ''] = r.page.went;
    expect(intent.startsWith('intent://provider.example:8080/movie/USER/PASS/42.avi#Intent;')).toBe(
      true,
    );
    expect(intent).toContain(';type=video/x-msvideo;');
    expect(intent).toContain(';S.title=Film;');
    expect(intent).toContain(
      ';S.browser_fallback_url=http%3A%2F%2F192.0.2.10%3A8080%2F%23%2Fmovie%2F42;end',
    );
    r.lifecycle.fire('hidden');
    await expect(opened).resolves.toBe('opened');
  });

  it('the page hidden within 2 s: opened; the watch and its timer are let go', async () => {
    const r = rig(true);
    const opened = portFor('android-browser', r).open('android-intent', AVI, { title: 'Film' });
    expect(r.lifecycle.listeners()).toBe(1);
    expect(r.clock.pending()).toBe(1);
    r.clock.advance(HINT_AFTER_MS - 1);
    r.lifecycle.fire('hidden');
    await expect(opened).resolves.toBe('opened');
    expect(r.lifecycle.listeners()).toBe(0);
    expect(r.clock.pending()).toBe(0);
  });

  it('nothing after 2 s: unknown (the screen shows the hint); a late hiding changes nothing', async () => {
    const r = rig(undefined);
    let answer: string | undefined;
    void portFor('android-browser', r)
      .open('android-intent', AVI, { title: 'Film' })
      .then((result) => {
        answer = result;
      });
    r.clock.advance(HINT_AFTER_MS - 1);
    await settled();
    expect(answer).toBeUndefined();
    r.clock.advance(1);
    await settled();
    expect(answer).toBe('unknown');
    expect(r.lifecycle.listeners()).toBe(0);
    r.lifecycle.fire('hidden');
    await settled();
    expect(answer).toBe('unknown');
  });

  it('the page no longer has the tap’s activation: failed, without going (Chrome would block it)', async () => {
    const r = rig(false);
    await expect(
      portFor('android-browser', r).open('android-intent', AVI, { title: 'Film' }),
    ).resolves.toBe('failed');
    expect(r.page.went).toEqual([]);
    expect(r.clock.pending()).toBe(0);
  });

  it('a stream that is not http(s): failed, without going', async () => {
    const r = rig(true);
    const rtmp: PlaybackSource = { ...AVI, url: 'rtmp://provider.example/live/USER/PASS/1' };
    await expect(
      portFor('android-browser', r).open('android-intent', rtmp, { title: 'Ch' }),
    ).resolves.toBe('failed');
    expect(r.page.went).toEqual([]);
  });

  it('a navigation that throws: failed; nothing left watching', async () => {
    const r = rig(true);
    const page: ExternalPage = {
      here: () => r.page.here(),
      activated: () => r.page.activated(),
      go: () => {
        throw new Error('blocked');
      },
    };
    await expect(
      portFor('android-browser', { ...r, page }).open('android-intent', AVI, { title: 'F' }),
    ).resolves.toBe('failed');
    expect(r.lifecycle.listeners()).toBe(0);
    expect(r.clock.pending()).toBe(0);
  });

  it('hands nothing over for another kind, or on a family without intent: URLs', async () => {
    const r = rig(true);
    for (const kind of ['copy-link', 'vlc-ios', 'launcher-bridge'] as const) {
      await expect(portFor('android-browser', r).open(kind, AVI, { title: 'F' })).resolves.toBe(
        'failed',
      );
    }
    for (const family of ['desktop-chromium', 'android-apk', 'android-launcher'] as const) {
      await expect(portFor(family, r).open('android-intent', AVI, { title: 'F' })).resolves.toBe(
        'failed',
      );
    }
    expect(r.page.went).toEqual([]);
  });
});

describe('browserPage (US-45d)', () => {
  it('here() is this page without user info; activated() reads navigator.userActivation', () => {
    const page = browserPage();
    const { origin, pathname, search, hash } = window.location;
    expect(page.here()).toBe(`${origin}${pathname}${search}${hash}`);
    // Chromium has `navigator.userActivation`; whether a tap is fresh depends on the run.
    expect([true, false]).toContain(page.activated());
  });
});
