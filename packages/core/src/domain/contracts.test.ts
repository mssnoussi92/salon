// Type-level tests of the domain contract (CORE-01). `pnpm typecheck` proves them; Vitest runs the
// few runtime assertions. Placeholder names only (ADR-0001).
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CATALOGUE_KINDS,
  DEFAULT_TRACK_PREFERENCES,
  ITEM_KINDS,
  LANGUAGE_CHIPS,
  LANG_TAGS,
  SORT_ORDERS,
  SOURCE_TYPES,
  TRACK_LANGS,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountStatus,
  type Category,
  type CategoryPref,
  type ContentLanguageSelection,
  type ItemSnapshot,
  type ItemSummary,
  type LangTag,
  type LastChannel,
  type LibrarySnapshot,
  type MovieDetail,
  type SeriesDetail,
  type ProgressInput,
  type Result,
  type FieldError,
  type SourcePrefs,
} from './index.ts';

const lk = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

describe('content-language tags (ADR-0019 §1)', () => {
  it('LangTag is exactly the six tags, and a category carries a list of them', () => {
    expect(LANG_TAGS).toEqual(['fr', 'ar', 'en', 'sub', 'dub-ar', 'other']);
    expectTypeOf<LangTag>().toEqualTypeOf<'fr' | 'ar' | 'en' | 'sub' | 'dub-ar' | 'other'>();
    expectTypeOf<Category['langTags']>().toEqualTypeOf<readonly LangTag[]>();
  });

  it('an untagged category is valid: [] means "not sure" (ADR-0019 §2)', () => {
    const notSure: Category = {
      kind: 'live',
      id: '7',
      name: 'Example Category',
      order: 1,
      adult: false,
      langTags: [],
    };
    expect(notSure.langTags).toHaveLength(0);
    const wrong = {
      kind: 'movie',
      id: '8',
      name: 'Example',
      order: 2,
      adult: false,
      langTags: ['de'],
    } as const;
    // @ts-expect-error: 'de' is not a LangTag; a non-household language is 'other'
    const tagged: Category = wrong;
    expect(tagged.id).toBe('8');
  });

  it('chips and track languages keep their fixed order (ADR-0019 §5, §6)', () => {
    expect(LANGUAGE_CHIPS).toEqual(['FR', 'AR', 'EN', 'SUB', 'DUB_AR']);
    expect(TRACK_LANGS).toEqual(['fr', 'ar', 'en']);
    expect(DEFAULT_TRACK_PREFERENCES).toEqual({
      audio: ['fr', 'ar', 'en'],
      subtitles: ['ar', 'fr', 'en'],
      autoSubtitles: true,
    });
    expectTypeOf<keyof ContentLanguageSelection>().toEqualTypeOf<'fr' | 'ar' | 'en' | 'sub'>();
  });
});

describe('catalogue kinds and items (03 §3.4.1)', () => {
  it('lists the kinds once each', () => {
    expect(SOURCE_TYPES).toEqual(['xtream', 'm3u', 'stalker']);
    expect(CATALOGUE_KINDS).toEqual(['live', 'movie', 'series']);
    expect(ITEM_KINDS).toEqual(['live', 'movie', 'series', 'episode']);
    expect(SORT_ORDERS).toEqual(['provider', 'added', 'a-z', 'rating']);
  });

  it('a compact item needs only its identity, names and categories', () => {
    const item: ItemSummary = {
      kind: 'movie',
      id: '12345',
      name: 'EN | Example Title (2020)',
      title: 'Example Title',
      year: 2020,
      categoryIds: ['123'],
    };
    expect(item.title).toBe('Example Title');
    expectTypeOf<ItemSummary['id']>().toEqualTypeOf<string>();
    expectTypeOf<ItemSummary['categoryIds']>().toEqualTypeOf<readonly string[]>();
  });

  it('a detail carries its own summary, so a reloaded detail page can show and play it (US-27 AC1)', () => {
    expectTypeOf<MovieDetail['summary']>().toEqualTypeOf<ItemSummary | undefined>();
    expectTypeOf<SeriesDetail['summary']>().toEqualTypeOf<ItemSummary | undefined>();
    const detail: MovieDetail = {
      id: '12345',
      tags: [],
      summary: {
        kind: 'movie',
        id: '12345',
        name: 'Example',
        title: 'Example',
        categoryIds: ['123'],
        container: 'mp4',
      },
    };
    expect(detail.summary?.container).toBe('mp4');
  });

  it('account status has no secret field', () => {
    expectTypeOf<AccountStatus>().not.toHaveProperty('password');
    expectTypeOf<AccountStatus>().not.toHaveProperty('username');
  });
});

describe('library records (03 §5.2; ADR-0007)', () => {
  it('live never creates progress (US-40 AC5)', () => {
    const input = {
      itemKey: itemKeyOf(lk, 'live', '1'),
      libraryKey: lk,
      kind: 'live',
      positionSec: 10,
      snapshot: { title: 'Example Channel' },
    } as const;
    // @ts-expect-error: a live channel has no progress record
    const progress: ProgressInput = input;
    expect(progress.positionSec).toBe(10);
  });

  it('a snapshot can filter, label and play an item without loading its category (US-16 AC4, AC5)', () => {
    const snapshot: ItemSnapshot = {
      title: 'Example Title',
      container: 'mkv',
      categoryIds: ['123'],
      langTags: ['sub'],
      adult: false,
    };
    expect(snapshot.langTags).toEqual(['sub']);
    // A record saved before these fields existed is still valid: no migration.
    const old: ItemSnapshot = { title: 'Example Title' };
    expect(old.categoryIds).toBeUndefined();
    expect(old.name).toBeUndefined();
    expect(old.backdrop).toBeUndefined();
    expectTypeOf<ItemSnapshot['langTags']>().toEqualTypeOf<readonly LangTag[] | undefined>();
    expectTypeOf<ItemSnapshot['name']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<ItemSnapshot['backdrop']>().toEqualTypeOf<string | undefined>();
  });

  it('the channel watched last is a live item of a library with its date and its list, and no progress (US-40 AC5)', () => {
    const last: LastChannel = {
      itemKey: itemKeyOf(lk, 'live', '1'),
      libraryKey: lk,
      kind: 'live',
      snapshot: { title: 'Example Channel', num: 1 },
      watchedAt: 1,
    };
    expect(last.watchedAt).toBe(1);
    expectTypeOf<LastChannel>().toExtend<LibrarySnapshot>();
    expectTypeOf<Exclude<keyof LastChannel, keyof LibrarySnapshot>>().toEqualTypeOf<
      'watchedAt' | 'listId'
    >();
    // A record from before it was kept has none (US-16 AC6).
    expectTypeOf<LastChannel['listId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<LastChannel>().not.toExtend<ProgressInput>();
  });

  it('every record is keyed by LibraryKey, never by a raw string', () => {
    expectTypeOf<SourcePrefs['libraryKey']>().toEqualTypeOf<typeof lk>();
    const pref: CategoryPref = {
      libraryKey: lk,
      kind: 'series',
      categoryId: '9',
      visibility: 'hide',
      nameSnapshot: 'example category',
      reason: 'user',
      updatedAt: 1,
    };
    expect(pref.visibility).toBe('hide');
    expectTypeOf<{ libraryKey: string }>().not.toExtend<Pick<CategoryPref, 'libraryKey'>>();
  });

  it('parseConfig returns a Result of field errors', () => {
    const refused: Result<{ baseUrl: string }, readonly FieldError[]> = {
      ok: false,
      error: [{ field: 'baseUrl', code: 'required' }],
    };
    expect(refused.ok).toBe(false);
  });
});

describe('the engine floor at type level (04 §1.3; AGENTS.md rule 8)', () => {
  it('core sees no DOM and no lib newer than ES2020', () => {
    // @ts-expect-error: core has no DOM lib
    expect(typeof document).toBe('undefined');
    // Array.prototype.at is ES2022 (Chromium 92), hidden by lib ES2020.
    expectTypeOf<number[]>().not.toHaveProperty('at');
  });

  it('env.d.ts adds the Chromium 79 subset of AbortController, URL, URLSearchParams, TextDecoder', () => {
    const controller = new AbortController();
    expectTypeOf(controller.signal).toEqualTypeOf<AbortSignal>();
    controller.abort();
    expect(controller.signal.aborted).toBe(true);
    // Newer than Chromium 79, so hidden: reason and abort(reason) (98), throwIfAborted (100), and
    // AbortSignal.timeout() and any() (103, 116): core has no AbortSignal value at all.
    expectTypeOf<AbortSignal>().not.toHaveProperty('reason');
    expectTypeOf<AbortSignal>().not.toHaveProperty('throwIfAborted');
    expectTypeOf<AbortController['abort']>().parameters.toEqualTypeOf<[]>();
    expectTypeOf<typeof globalThis>().toHaveProperty('AbortController');
    expectTypeOf<typeof globalThis>().not.toHaveProperty('AbortSignal');

    const url = new URL('player_api.php?action=x', 'http://provider.example:8080/a/');
    expect(url.origin).toBe('http://provider.example:8080');
    expect(url.pathname).toBe('/a/player_api.php');
    expect(url.searchParams.get('action')).toBe('x');
    expectTypeOf(URL).not.toHaveProperty('canParse'); // Chromium 120
    expectTypeOf(URL).not.toHaveProperty('parse'); // Chromium 126

    const query = new URLSearchParams({ username: 'USER', action: 'get_live_streams' });
    query.sort();
    expect(query.toString()).toBe('action=get_live_streams&username=USER');
    expectTypeOf<URLSearchParams>().not.toHaveProperty('size'); // Chromium 113

    const decoder = new TextDecoder('utf-8', { fatal: true });
    expect(decoder.decode(new Uint8Array([0x63, 0x61, 0x66, 0xc3, 0xa9]))).toBe('café');
  });
});
