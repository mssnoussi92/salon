// The playability badge's rules (US-28 AC1–AC4; 05 §2.3, §4.8; DESIGN.md §17.2) over US-43's real
// RouteSelector and the app's capability table: each answer to its phrase, the format it names, its
// icon and "Try here anyway"; "Plays in VLC" only where the device offers VLC; a learned failure
// says so; the words in English and French. Placeholders only.
import type { Playability } from '@salon/core/app';
import { itemKeyOf, type Codecs, type ItemSummary } from '@salon/core/domain';
import {
  writable,
  type ExternalKind,
  type PlaybackController,
  type PlaybackSource,
} from '@salon/core/ports';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { Translator } from '../../i18n/types.ts';
import type { AppServices } from '../../shell/types.ts';
import { badgeFacts, badgeProps, playabilityReader, playableOf } from './playability.ts';
import { ACCOUNT, CHROMIUM_SAYS, routeSelector } from './test-support.tsx';
import type { DetailAccount } from './types.ts';

let en: Translator['t'];
let fr: Translator['t'];
beforeAll(async () => {
  en = (await createI18n({ deviceLanguage: 'en-GB' })).translator.get().t;
  fr = (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get().t;
});

const film = (container: string, extra: Partial<ItemSummary> = {}): ItemSummary => ({
  kind: 'movie',
  id: '42',
  name: 'Film 42',
  title: 'Film 42',
  categoryIds: ['100'],
  container,
  ...extra,
});

/** A source as the player resolves it: a placeholder URL the selector must never keep. */
const source = (container: string): PlaybackSource => ({
  url: `http://provider.example:8080/movie/USER/PASS/42.${container}`,
  mode: 'vod',
  container,
});

const active = writable<DetailAccount | null>(ACCOUNT);

/** A reader over `selector`, the device offering `offered` for every item. */
function reader(selector = routeSelector(), offered: readonly ExternalKind[] = []) {
  const externalOptions = vi.fn<PlaybackController['externalOptions']>(() => offered);
  const services: AppServices = {
    playability: selector,
    playback: { externalOptions } as unknown as PlaybackController,
  };
  return { read: playabilityReader(services, active), externalOptions };
}

/** The badge's words as the page shows them. */
function words(t: Translator['t'], item: ItemSummary, codecs?: Codecs, r = reader().read) {
  const badge = badgeProps(t, r.of(item, codecs === undefined ? undefined : { codecs }));
  return badge === null
    ? null
    : `${badge.label === undefined ? '' : `${badge.label} · `}${badge.text}`;
}

describe('desktop Chromium (the owner’s laptop)', () => {
  it('MP4 and MKV play: no badge, Play stays Play (AC3: unknown shows none)', () => {
    const { read } = reader();
    for (const container of ['mp4', 'mkv']) {
      expect(read.of(film(container))).toEqual({
        badge: null,
        tryHere: false,
        external: [],
        lead: null,
      });
    }
  });

  it('MP4 and MKV with Copy stream link offered (US-45a): listed, never leading the row', () => {
    const { read } = reader(routeSelector(), ['copy-link']);
    for (const container of ['mp4', 'mkv']) {
      expect(read.of(film(container))).toEqual({
        badge: null,
        tryHere: false,
        external: ['copy-link'],
        lead: null,
      });
    }
  });

  it('AVI: the table puts another app first; none is offered yet, so it says it doesn’t play here', () => {
    const playable = reader().read.of(film('avi'));
    expect(playable).toEqual({
      badge: { phrase: 'unsupported', label: 'AVI', icon: 'alert', warn: true },
      tryHere: true,
      external: [],
      lead: null,
    });
    expect(words(en, film('avi'))).toBe('AVI · Doesn’t play on this device');
    expect(words(fr, film('avi'))).toBe('AVI · Illisible sur cet appareil');
  });

  it('AVI with Copy stream link offered (US-45a): "Plays in another app", and it leads the row', () => {
    const { read } = reader(routeSelector(), ['copy-link']);
    expect(read.of(film('avi'))).toEqual({
      badge: { phrase: 'app', label: 'AVI', icon: 'external-app', warn: false },
      tryHere: true,
      external: ['copy-link'],
      lead: 'copy-link',
    });
    expect(words(en, film('avi'), undefined, read)).toBe('AVI · Plays in another app');
    expect(words(fr, film('avi'), undefined, read)).toBe('AVI · Se lit dans une autre app');
  });

  it('AC-3 sound (AC2): "Likely no sound: AC-3", a warning, and Play stays Play', () => {
    const codecs = { video: 'h264', audio: 'ac3' };
    const playable = reader().read.of(film('mp4'), { codecs });
    expect(playable).toMatchObject({
      badge: { phrase: 'sound', label: 'AC-3', icon: 'warning', warn: true },
      tryHere: false,
    });
    expect(badgeProps(en, playable ?? null)).toEqual({
      text: 'Likely no sound: AC-3',
      icon: 'warning',
      warn: true,
    });
    expect(badgeProps(fr, playable ?? null)?.text).toBe('Son probablement absent : AC-3');
    // Brief (a phone's row): the codec shows, the words are for screen readers.
    expect(badgeProps(en, playable ?? null, true)).toEqual({
      text: 'Likely no sound: AC-3',
      label: 'AC-3',
      icon: 'warning',
      warn: true,
      brief: true,
    });
    expect(words(en, film('mp4'), { audio: 'eac3' })).toBe('Likely no sound: E-AC-3');
  });

  it('DTS (AC2): the codec named, "Try here anyway"', () => {
    expect(reader().read.of(film('mkv'), { codecs: { audio: 'dts' } })).toMatchObject({
      badge: { phrase: 'unsupported', label: 'DTS' },
      tryHere: true,
    });
    expect(words(en, film('mkv'), { audio: 'dts' })).toBe('DTS · Doesn’t play on this device');
  });

  it('a series has nothing to play itself; a live channel plays through hls.js', () => {
    const { read } = reader();
    expect(read.of(film('', { kind: 'series' }))?.badge).toBeNull();
    expect(read.of(film('', { kind: 'live' }))).toEqual({
      badge: null,
      tryHere: false,
      external: [],
      lead: null,
    });
  });
});

describe('the element doubts the container (canPlayType says no)', () => {
  const NO_MKV = { ...CHROMIUM_SAYS, 'video/x-matroska': '' } as const;

  it('the LG (the app’s player only): "MKV · May not play on this device", Play stays Play', () => {
    const r = reader(routeSelector('lg-webos-browser', NO_MKV)).read;
    expect(r.of(film('mkv'))).toMatchObject({
      badge: { phrase: 'maybe', label: 'MKV', icon: 'warning', warn: true },
      tryHere: false,
    });
    expect(words(en, film('mkv'), undefined, r)).toBe('MKV · May not play on this device');
    expect(words(fr, film('mkv'), undefined, r)).toBe('MKV · Lecture incertaine sur cet appareil');
  });

  it('a desktop (Copy stream link moves first): the same words, and Try here anyway', () => {
    const r = reader(routeSelector('desktop-firefox', NO_MKV)).read;
    expect(r.of(film('mkv'))).toMatchObject({
      badge: { phrase: 'maybe', label: 'MKV', icon: 'warning' },
      tryHere: true,
      lead: null,
    });
    // Offered (US-45a), Copy stream link leads the row; the badge names it.
    const offered = reader(routeSelector('desktop-firefox', NO_MKV), ['copy-link']).read;
    expect(offered.of(film('mkv'))).toMatchObject({
      badge: { phrase: 'app', label: 'MKV' },
      tryHere: true,
      lead: 'copy-link',
    });
  });
});

describe('a learned failure (AC3)', () => {
  it('a format failure on MKV gives every MKV film the badge, and forgetting it takes it away', async () => {
    const selector = routeSelector();
    const r = reader(selector).read;
    expect(r.of(film('mkv'))?.badge).toBeNull();
    const before = r.changes.get();
    await selector.rememberFailure(source('mkv'), 'html5');
    expect(r.changes.get()).toBeGreaterThan(before);
    expect(r.of(film('mkv', { id: '43' }))).toMatchObject({
      badge: { phrase: 'failed', label: 'MKV', icon: 'alert', warn: true },
      tryHere: true,
    });
    expect(words(en, film('mkv'), undefined, r)).toBe('MKV · Didn’t play on this device');
    expect(words(fr, film('mkv'), undefined, r)).toBe('MKV · N’a pas pu être lu sur cet appareil');
    // MP4 isn't touched.
    expect(r.of(film('mp4'))?.badge).toBeNull();
    // "Try here anyway" played it (the controller forgets at the first frame).
    await selector.forgetFailure(source('mkv'), 'html5');
    expect(r.of(film('mkv'))?.badge).toBeNull();
  });
});

describe('the iPhone (US-28 AC1)', () => {
  it('MKV with VLC offered: "MKV · Plays in VLC", VLC first, Try here anyway', () => {
    const { read } = reader(routeSelector('ios-safari', { 'video/mp4': 'maybe' }), ['vlc-ios']);
    expect(read.of(film('mkv'))).toEqual({
      badge: { phrase: 'vlc', label: 'MKV', icon: 'external-app', warn: false },
      tryHere: true,
      external: ['vlc-ios'],
      lead: 'vlc-ios',
    });
    expect(words(en, film('mkv'), undefined, read)).toBe('MKV · Plays in VLC');
    expect(words(fr, film('mkv'), undefined, read)).toBe('MKV · Se lit dans VLC');
  });
});

describe('the reader', () => {
  it('no selector in the app: no answer, nothing changes', () => {
    const r = playabilityReader({}, active);
    expect(r.of(film('avi'))).toBeNull();
    expect(r.changes.get()).toBe(0);
  });

  it('asks the player which apps it offers with the item and the active account, never a URL', () => {
    const { read, externalOptions } = reader();
    read.of(film('avi'));
    expect(externalOptions).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: film('avi'),
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', '42'),
    });
  });

  it('with no active account, no app is offered', () => {
    const nobody = writable<DetailAccount | null>(null);
    const externalOptions = vi.fn<PlaybackController['externalOptions']>(() => ['copy-link']);
    const r = playabilityReader(
      {
        playability: routeSelector(),
        playback: { externalOptions } as unknown as PlaybackController,
      },
      nobody,
    );
    expect(r.of(film('avi'))?.badge?.phrase).toBe('unsupported');
    expect(externalOptions).not.toHaveBeenCalled();
  });
});

describe('badgeFacts on answers the v1 table doesn’t give', () => {
  const answer = (extra: Partial<Playability>): Playability => ({
    verdict: 'may-not-play',
    badge: 'may-not-play',
    container: 'mkv',
    routes: [],
    external: [],
    externalFirst: false,
    ...extra,
  });

  it('a rule’s own may-not-play badge; another codec in capitals; no format known', () => {
    expect(badgeFacts(answer({ reason: 'container' }), [])).toEqual({
      phrase: 'maybe',
      label: 'MKV',
      icon: 'warning',
      warn: true,
    });
    expect(badgeFacts(answer({ reason: 'codec', codec: 'opus' }), [])?.label).toBe('OPUS');
    expect(badgeFacts(answer({ reason: 'codec', codec: 'hevc' }), [])?.label).toBe('HEVC');
    expect(badgeFacts(answer({ container: '', reason: 'no-engine' }), [])).toEqual({
      phrase: 'maybe',
      icon: 'warning',
      warn: true,
    });
    expect(badgeProps(en, playableOf(answer({ container: '' }), []))).toEqual({
      text: 'May not play on this device',
      icon: 'warning',
      warn: true,
      brief: false,
    });
    expect(
      badgeProps(en, playableOf(answer({ badge: 'no-sound-likely', container: '' }), [])),
    ).toEqual({ text: 'Likely no sound', icon: 'warning', warn: true });
  });

  it('another app offered that the route doesn’t list is not drawn', () => {
    const external = answer({
      verdict: 'wont-play',
      badge: 'plays-in-external',
      external: ['android-intent'],
    });
    expect(playableOf(external, ['copy-link'])).toMatchObject({
      badge: { phrase: 'unsupported' },
      external: [],
      lead: null,
    });
    expect(playableOf(external, ['android-intent']).badge?.phrase).toBe('app');
  });

  it('the row is led only by the route’s first app, put first by the route and offered here', () => {
    const first = answer({
      verdict: 'wont-play',
      badge: 'plays-in-external',
      external: ['vlc-ios', 'copy-link'],
      externalFirst: true,
    });
    expect(playableOf(first, ['vlc-ios', 'copy-link']).lead).toBe('vlc-ios');
    // The first isn't offered: nothing leads, the second stays listed (⋯ More).
    expect(playableOf(first, ['copy-link'])).toMatchObject({ lead: null, external: ['copy-link'] });
    // Listed after an in-app route: never first.
    expect(playableOf({ ...first, externalFirst: false }, ['vlc-ios']).lead).toBeNull();
  });
});
