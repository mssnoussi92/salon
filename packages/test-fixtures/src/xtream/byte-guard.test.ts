// The byte guard wired end to end (CORE-04d; ADR-0004 §7, US-26 AC5; 03 §3.4.2, §6.2): the Xtream
// provider made by the factory with a device profile's `limits.maxCategoryBytes` (PLT-03 data),
// sending through the real RequestScheduler (CORE-06) to FixtureTransport, which enforces
// `maxBytes` the way the web transport does: a streamed counter, or a readable `Content-Length`.
// QA-04's huge category is built at its default 40 MiB, above every profile's limit. The fetch
// transport itself is tested against the mock provider in platform-web (src/http). Placeholders
// only (AGENTS.md rule 2).
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import { MB, START_MAX_CATEGORY_BYTES, type DeviceInfo } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { HUGE_CATEGORY } from '../../generate-catalogue/index.ts';
import { FIXTURE_IDS } from './constants.ts';
import { collect, failureOf, setupProvider, type ProviderSetupOptions } from './harness.ts';

const LIMITS = [...new Set(CAPABILITY_TABLE.profiles.map((p) => p.limits.maxCategoryBytes))];
/** FixtureTransport's pieces are one list item each: the streamed guard stops within one item. */
const ONE_ITEM = 2_000;

/** One catalogue for the whole file (built once per size), with the 40 MiB huge category. */
const setup = (options: ProviderSetupOptions) =>
  setupProvider({ hugeMinBytes: HUGE_CATEGORY.minBytes, ...options });

/** The limit of the profile a device gets (capabilityProfileFor), as the data runtime reads it. */
const limitOf = (family: DeviceInfo['family'], name: DeviceInfo['engine']['name'], major: number) =>
  capabilityProfileFor({ family, engine: { name, major } }).limits.maxCategoryBytes;

describe('the profiles’ limits (PLT-03, PLT-03b)', () => {
  it('are OD-13’s values (capability table v2), each below the huge category', () => {
    // OD-13: the TVs from OD-08's starting 4 MB to 12 MB; a phone or a tablet takes the desktop's.
    expect(limitOf('lg-webos-browser', 'chromium', 79)).toBe(12 * MB);
    expect(limitOf('android-launcher', 'chromium', 87)).toBe(12 * MB);
    expect(limitOf('ios-standalone', 'webkit', 16)).toBe(START_MAX_CATEGORY_BYTES.iphone);
    expect(limitOf('android-browser', 'chromium', 131)).toBe(START_MAX_CATEGORY_BYTES.desktop);
    expect(limitOf('desktop-chromium', 'chromium', 140)).toBe(START_MAX_CATEGORY_BYTES.desktop);
    expect([...LIMITS].sort((a, b) => a - b)).toEqual([12 * MB, 32 * MB]);
    for (const limit of LIMITS) expect(limit).toBeLessThan(HUGE_CATEGORY.minBytes);
  });
});

describe.each(['stream', 'content-length'] as const)(
  'a category past the device’s limit (guard: %s)',
  (byteGuard) => {
    it.each(LIMITS)(
      'limit %i: CATEGORY_TOO_LARGE before parsing, sent once, never retried',
      async (maxCategoryBytes) => {
        const { transport, http, provider, log } = setup({ maxCategoryBytes, byteGuard });
        transport.use('huge');
        const error = await failureOf(
          collect(provider.listItems('movie', FIXTURE_IDS.vodCategory)),
        );
        expect([error.code, error.op]).toEqual(['CATEGORY_TOO_LARGE', 'load-category']);
        // Streamed: where the counter passed the limit. Content-Length: the whole size.
        const [above, below] =
          byteGuard === 'stream'
            ? [maxCategoryBytes, maxCategoryBytes + ONE_ITEM]
            : [HUGE_CATEGORY.minBytes - 1, Number.POSITIVE_INFINITY];
        expect(error.approxBytes).toBeGreaterThan(above);
        expect(error.approxBytes).toBeLessThan(below);
        expect(
          transport.requests().map((r) => [r.call, r.params['category_id'], r.maxBytes, r.outcome]),
        ).toEqual([['get_vod_streams', FIXTURE_IDS.vodCategory, maxCategoryBytes, 'too-large']]);
        // Nothing was parsed: no skipped-entries line, no retry line; the slot is free.
        expect(log.entries).toEqual([]);
        expect(http.stats()).toEqual({
          inFlight: 0,
          queued: { user: 0, visible: 0, background: 0 },
        });
      },
    );
  },
);

describe('the rest is untouched', () => {
  it('a 5,000-film category opens under the TV limit, in pages, with the limit on its request', async () => {
    const { transport, provider } = setup({ maxCategoryBytes: START_MAX_CATEGORY_BYTES.tv });
    const pages = await collect(provider.listItems('movie', FIXTURE_IDS.largeVodCategory));
    expect(pages.flat()).toHaveLength(5_000);
    expect(transport.requests().map((r) => [r.maxBytes, r.outcome])).toEqual([[4 * MB, 'read']]);
  });

  it('category lists, details and now/next carry no limit; neither do the server’s whole lists', async () => {
    const { transport, provider } = setup({ maxCategoryBytes: START_MAX_CATEGORY_BYTES.tv });
    await provider.listCategories('movie');
    await provider.getMovieDetail?.(FIXTURE_IDS.movie);
    await provider.getNowNext?.({
      kind: 'live',
      id: FIXTURE_IDS.epgChannel,
      name: 'Example Channel',
      title: 'Example Channel',
      categoryIds: [FIXTURE_IDS.liveCategory],
    });
    const server = setup({ role: 'server' });
    // eslint-disable-next-line salon/no-list-all-items-on-device -- the server's own path (ADR-0004 §5)
    const all = server.provider.listAllItems?.('live');
    if (all === undefined) throw new Error('no listAllItems');
    await collect(all);
    expect(
      [...transport.requests(), ...server.transport.requests()].map((r) => [r.call, r.maxBytes]),
    ).toEqual([
      ['get_vod_categories', undefined],
      ['get_vod_info', undefined],
      ['get_short_epg', undefined],
      ['get_live_streams', undefined],
    ]);
  });
});
