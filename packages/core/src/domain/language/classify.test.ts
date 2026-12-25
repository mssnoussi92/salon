// The content-language classifier (CORE-18a; ADR-0019 §1; PRD US-63 AC3, AC4). Placeholder names
// only (ADR-0001). QA-01b's full case list runs over it in packages/test-fixtures
// (content-languages.classify.test.ts); these tests pin each rule on its own. The other ways to write
// a category's code, of version 2, are in category-code.test.ts.
import { describe, expect, it } from 'vitest';
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import { processorTime } from '../processor-time.test-support.ts';
import { classifyCategory } from './classify.ts';
import { readItemSignals } from './name-reader.ts';
import { NO_CATEGORY_RULES } from './rules.test-support.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import { LANGUAGE_RULE_KINDS, type ContentLanguageRules } from './types.ts';

const classify = (name: string, kind: CatalogueKind = 'movie') =>
  classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
const tagsOf = (name: string, kind: CatalogueKind = 'movie'): readonly LangTag[] =>
  classify(name, kind).tags;
const rulesOf = (name: string, kind: CatalogueKind = 'movie') => [
  ...new Set(classify(name, kind).matched.map((m) => m.rule)),
];

/** The household's languages: a category with one of these tags is in "Your languages". */
const YOURS: readonly LangTag[] = ['fr', 'ar', 'en', 'sub', 'dub-ar'];

/** The review group (UX §4.17), from the tags alone; CORE-18b owns the visibility function. */
const groupOf = (tags: readonly LangTag[]): 'yours' | 'not-sure' | 'other' =>
  tags.some((t) => YOURS.includes(t)) ? 'yours' : tags.length === 0 ? 'not-sure' : 'other';

/** Ticked with all four switches on and no override (US-63 AC3): only "other" is unticked. */
const tickedByDefault = (tags: readonly LangTag[]): boolean => groupOf(tags) !== 'other';

describe('US-63 AC4: classifier checks, word for word', () => {
  const ac4: readonly (readonly [string, CatalogueKind, readonly LangTag[], boolean])[] = [
    ['FR | Action', 'movie', ['fr'], true],
    ['French Movies | أفلام فرنسية', 'movie', ['fr'], true],
    ['Tunisia تونس', 'live', ['ar'], true],
    ['Turkish Series [مترجم]', 'series', ['sub', 'other'], true],
    ['English Sub', 'series', ['sub'], true],
    ['Cartoons [مدبلج]', 'series', ['dub-ar'], true],
    ['Kids [AR-DUB]', 'series', ['dub-ar'], true],
    ['Series MODBLJ', 'series', ['dub-ar'], true],
    ['DE | Filme', 'movie', ['other'], false],
    ['Germany', 'live', ['other'], false],
  ];

  it.each(ac4)('%s (%s) → %j, ticked: %s', (name, kind, tags, ticked) => {
    const result = classify(name, kind);
    expect(result.tags).toEqual(tags);
    expect(result.notSure).toBe(false);
    expect(tickedByDefault(result.tags)).toBe(ticked);
  });

  it.each(['live', 'movie', 'series'] as const)(
    'Kids and Anime (%s) → Not sure, ticked',
    (kind) => {
      for (const name of ['Kids', 'Anime']) {
        const result = classify(name, kind);
        expect(result).toEqual({
          tags: [],
          matched: [],
          notSure: true,
          unclaimed: [name.toLowerCase()],
          places: [],
        });
        expect(groupOf(result.tags)).toBe('not-sure');
        expect(tickedByDefault(result.tags)).toBe(true);
      }
    },
  );

  it('Français only for the bilingual name: the Arabic half does not make it Arabic', () => {
    expect(tagsOf('French Movies | أفلام فرنسية')).not.toContain('ar');
  });

  it('English Sub is Subtitled, not English; Dub AR is ticked by العربية, not tagged ar', () => {
    expect(tagsOf('English Sub', 'series')).not.toContain('en');
    expect(tagsOf('Kids [AR-DUB]', 'series')).not.toContain('ar');
  });
});

describe('rule 1: markers', () => {
  it('match in brackets or as phrases, with or without diacritics', () => {
    for (const name of [
      'Example Films [مترجم]',
      'Example Films مترجم',
      'Example Films [مُترجَم]',
      'Example Films [مـترجم]',
      'Example Films Subtitled',
      'Example Films VOSTFR',
      'Example Films Multi-Sub',
      'Example Films MULTI SUB',
      'Example Films Sub',
    ]) {
      expect(tagsOf(name), name).toEqual(['sub']);
    }
    for (const name of [
      'Example [مدبلج]',
      'Example MODBLJ',
      'Example [AR-DUB]',
      'Example AR DUB',
    ]) {
      expect(tagsOf(name), name).toEqual(['dub-ar']);
    }
  });

  it('accept the Arabic feminine and the article: مترجمة, المدبلجة', () => {
    expect(tagsOf('أفلام مترجمة')).toEqual(['sub']);
    expect(tagsOf('الأفلام المدبلجة')).toEqual(['dub-ar']);
  });

  it('consume their words: the longest phrase wins, and its words count for nothing else', () => {
    expect(classify('Example Drama English Sub', 'series').matched).toEqual([
      { rule: 'marker', tag: 'sub', phrase: 'English Sub' },
    ]);
    expect(tagsOf('Example Arabic Sub')).toEqual(['sub']);
    expect(tagsOf('AR-DUB | Example Kids')).toEqual(['dub-ar']);
  });

  it('can both apply: dubbed and subtitled', () => {
    expect(tagsOf('Example [AR-DUB] [مترجم]')).toEqual(['sub', 'dub-ar']);
  });
});

describe('rule 2: prefixes', () => {
  it('read the 2–3 letters before the first |, : or -', () => {
    expect(tagsOf('FR | Example')).toEqual(['fr']);
    expect(tagsOf('AR: Example')).toEqual(['ar']);
    expect(tagsOf('EN - Example')).toEqual(['en']);
    expect(tagsOf('ENG|Example')).toEqual(['en']);
    expect(tagsOf('it | Example')).toEqual(['other']);
    expect(classify('FR | Example').matched).toEqual([{ rule: 'prefix', tag: 'fr', phrase: 'FR' }]);
  });

  it('skip separators the name starts with, and accept brackets around the code', () => {
    expect(tagsOf('|FR| Example')).toEqual(['fr']);
    expect(tagsOf(' - AR - Example')).toEqual(['ar']);
    expect(tagsOf('[EN] | Example')).toEqual(['en']);
  });

  it('need exactly one word of 2–3 letters, from the table, before the separator', () => {
    expect(classify('MULTI | Example').notSure).toBe(true);
    expect(classify('VIP | Example').notSure).toBe(true);
    expect(classify('4K | Example').notSure).toBe(true);
    expect(classify('F | Example').notSure).toBe(true);
  });

  it('count only at the start', () => {
    expect(classify('Example FR | Example').notSure).toBe(true);
    expect(classify('Example | FR | Example').notSure).toBe(true);
    // A hyphen inside a word ends the prefix too: "Sci-Fi" is not a language.
    expect(classify('Sci-Fi Example').notSure).toBe(true);
  });

  it('combine with markers and words', () => {
    expect(tagsOf('FR | Example English Sub')).toEqual(['fr', 'sub']);
    expect(tagsOf('FR | Example English Movies')).toEqual(['fr', 'en']);
    expect(rulesOf('AR | Example Turkish Series [مترجم]', 'series')).toEqual([
      'marker',
      'prefix',
      'word',
    ]);
  });
});

describe('rule 3: language words', () => {
  it('match in either script, with accents and case folded', () => {
    expect(tagsOf('Example Films Français')).toEqual(['fr']);
    expect(tagsOf('Example FRANCAISE')).toEqual(['fr']);
    expect(tagsOf('مسلسلات عربية')).toEqual(['ar']);
    expect(tagsOf('Example English')).toEqual(['en']);
    expect(tagsOf('Example Türkçe')).toEqual(['other']);
  });

  it('accept the Arabic article, the feminine, both, and hamza or alef spellings', () => {
    expect(tagsOf('أفلام فرنسية')).toEqual(['fr']);
    expect(tagsOf('القنوات الفرنسية')).toEqual(['fr']);
    expect(tagsOf('أفلام إنجليزية')).toEqual(['en']);
    expect(tagsOf('افلام انجليزيه')).toEqual(['en']);
    expect(tagsOf('قنوات تركية', 'live')).toEqual(['other']);
    expect(tagsOf('القنوات الألمانية', 'live')).toEqual(['other']);
  });

  it('match each part of a bilingual name on its own and merge the tags', () => {
    expect(classify('Example French Movies | أفلام عربية').matched).toEqual([
      { rule: 'word', tag: 'fr', phrase: 'French' },
      { rule: 'word', tag: 'ar', phrase: 'عربي' },
    ]);
  });
});

describe('rule 4: country names', () => {
  it('tag live categories', () => {
    expect(tagsOf('Example France', 'live')).toEqual(['fr']);
    expect(tagsOf('Example تونس', 'live')).toEqual(['ar']);
    expect(tagsOf('Example Germany', 'live')).toEqual(['other']);
    expect(tagsOf('Example United Kingdom', 'live')).toEqual(['en']);
  });

  it('never tag films or series', () => {
    expect(classify('Example France', 'movie').notSure).toBe(true);
    expect(classify('Example Tunisia تونس', 'series').notSure).toBe(true);
  });

  it('apply only when no prefix or language word matched; a marker does not stop them', () => {
    expect(tagsOf('FR | Example Tunisia', 'live')).toEqual(['fr']);
    expect(tagsOf('Example German Channels Tunisia', 'live')).toEqual(['other']);
    expect(tagsOf('Example France [مترجم]', 'live')).toEqual(['fr', 'sub']);
  });
});

describe('"not sure" is a result of its own, never a guess', () => {
  it('Arabic words beside others are no signal: only a name wholly in Arabic letters is (rule 5)', () => {
    for (const name of ['Example Movies | أفلام مثال', 'Example مثال', 'مثال | Example 2']) {
      expect(classify(name, 'live'), name).toMatchObject({ tags: [], matched: [], notSure: true });
    }
    expect(classify('قنوات مثال', 'live')).toMatchObject({
      tags: ['ar'],
      matched: [{ rule: 'script', tag: 'ar', phrase: '' }],
    });
  });

  it('nothing is inferred from genre words, codes that are not languages, or empty names', () => {
    for (const name of ['Example Sports', 'Example 4K', 'Example HD', 'VOD', '', '  |  ']) {
      expect(classify(name, 'live').notSure, name).toBe(true);
    }
  });

  it('holds for many names built from non-signal words', () => {
    const words = ['Example', 'Kids', 'Sports', 'Documentary', 'مثال', 'قنوات', '4K', 'HD', 'Top'];
    const separators = [' ', ' | ', ': ', ' - ', ' [', '] '];
    for (let i = 0; i < 500; i += 1) {
      const name = [0, 1, 2, 3]
        .map((k) => (words[(i * 7 + k * 3) % words.length] as string) + separators[(i + k) % 6])
        .join('');
      // Rule 5 has the names in Arabic letters alone.
      if (!/[a-z]{3}/.test(name)) continue;
      expect(classify(name, 'live').notSure, name).toBe(true);
    }
  });
});

describe('the result', () => {
  const names: readonly (readonly [string, CatalogueKind])[] = [
    ['AR | Example Turkish Series [مترجم] English Sub', 'series'],
    ['Example Tunisia تونس France', 'live'],
    ['Example French Movies | أفلام عربية | English', 'movie'],
    ['Kids', 'live'],
  ];

  it.each(names)('%s: tags in LANG_TAGS order without repeats, matched in rule order', (n, k) => {
    const result = classify(n, k);
    expect(result.tags).toEqual(LANG_TAGS.filter((tag) => result.tags.includes(tag)));
    expect(new Set(result.matched.map((m) => m.tag))).toEqual(new Set(result.tags));
    const order = result.matched.map((m) => LANGUAGE_RULE_KINDS.indexOf(m.rule));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(result.notSure).toBe(result.tags.length === 0);
    expect(result.notSure).toBe(result.matched.length === 0);
  });

  it('is the same on every call, and leaves the rules untouched', () => {
    const before = JSON.stringify(CONTENT_LANGUAGE_RULES);
    const first = classify('AR | Example English Sub', 'series');
    classify('Example Films [مترجم]');
    expect(classify('AR | Example English Sub', 'series')).toEqual(first);
    expect(JSON.stringify(CONTENT_LANGUAGE_RULES)).toBe(before);
  });
});

describe('the rules are data', () => {
  const custom: ContentLanguageRules = {
    dataVersion: 99,
    prefixSeparators: ['/'],
    partSeparators: ['', '/'],
    markers: { sub: ['Subs', '[]'] },
    prefixes: { fr: ['FRA', 'FRANCE', 'F R'], en: ['FRA'] },
    words: { en: ['Inglés', 'English Subs'], other: ['Example Words Here'] },
    categories: NO_CATEGORY_RULES,
  };

  it('classifies with the rules it is given, not the built-in ones', () => {
    expect(classifyCategory('FRA / Example', 'movie', custom).tags).toEqual(['fr']);
    expect(classifyCategory('FR | Example', 'movie', custom).notSure).toBe(true);
    expect(classifyCategory('Example INGLES', 'movie', custom).tags).toEqual(['en']);
    expect(classifyCategory('Example Tunisia', 'live', custom).notSure).toBe(true);
  });

  it('ignores phrases that normalise to nothing and prefixes that are not 2–3 letters', () => {
    expect(classifyCategory('FRANCE / Example', 'movie', custom).notSure).toBe(true);
    expect(classifyCategory('F R / Example', 'movie', custom).notSure).toBe(true);
    expect(classifyCategory('Example []', 'movie', custom).notSure).toBe(true);
  });

  it('keeps the first tag of a prefix listed twice', () => {
    expect(classifyCategory('FRA / Example', 'movie', custom).tags).toEqual(['fr']);
  });

  it('lets a marker consume a word a longer language phrase needed', () => {
    expect(classifyCategory('Example English Subs', 'movie', custom).matched).toEqual([
      { rule: 'marker', tag: 'sub', phrase: 'Subs' },
    ]);
  });

  it('never lets a phrase run past the end of the name or across parts', () => {
    expect(classifyCategory('Example Words', 'movie', custom).notSure).toBe(true);
    expect(classifyCategory('Example Words / Here', 'movie', custom).notSure).toBe(true);
    expect(classifyCategory('Example Words Here', 'movie', custom).tags).toEqual(['other']);
  });
});

describe('speed (loose bound: never flaky)', () => {
  it('classifies 351 names (the household list size) well within the budget', () => {
    const base = [
      'FR | Example Films',
      'French Movies | أفلام فرنسية',
      'Turkish Series [مترجم]',
      'Example Tunisia تونس',
      'Example Kids',
      'AR | Example English Sub',
    ];
    const names = Array.from({ length: 351 }, (_, i) => `${base[i % base.length] as string} ${i}`);
    const spent = processorTime();
    let tagged = 0;
    for (const name of names) if (!classify(name, 'live').notSure) tagged += 1;
    const elapsed = spent();
    expect(tagged).toBe(351 - Math.ceil((351 - 4) / 6));
    // About 4 ms on the laptop under load; 100× that still passes.
    expect(elapsed).toBeLessThan(400);
  });
});

describe('the words no rule consumed, and an item name read for matching (CORE-19b; ADR-0020 §2)', () => {
  it('unclaimed: the folded words left after every rule, in name order, repeats kept', () => {
    expect(classify('FR | Example Sports News', 'live').unclaimed).toEqual([
      'example',
      'sports',
      'news',
    ]);
    expect(classify('French Movies | أفلام فرنسية').unclaimed).toEqual(['movies', 'افلام']);
    expect(classify('Turkish Series [مترجم]', 'series').unclaimed).toEqual(['series']);
    expect(classify('Example Tunisia تونس', 'live').unclaimed).toEqual(['example']);
    // Not lost for matching: the tag says "Arabic", the place which country.
    expect(classify('Example Tunisia تونس', 'live').places).toEqual(['tn']);
    // Country names count on live only: on films they stay.
    expect(classify('Example Tunisia تونس', 'movie').unclaimed).toEqual([
      'example',
      'tunisia',
      'تونس',
    ]);
    expect(classify('Example Example 2', 'movie').unclaimed).toEqual(['example', 'example', '2']);
    expect(classify('  |  ', 'movie').unclaimed).toEqual([]);
  });

  it('readItemSignals reads the markers and a leading prefix code only', () => {
    expect(readItemSignals('FR: Example Channel HD', CONTENT_LANGUAGE_RULES)).toEqual([
      { word: 'fr', match: { rule: 'prefix', tag: 'fr', phrase: 'FR' } },
      { word: 'example' },
      { word: 'channel' },
      { word: 'hd' },
    ]);
    const sub = { rule: 'marker', tag: 'sub', phrase: 'Multi-Sub' };
    expect(readItemSignals('Example Film Multi-Sub', CONTENT_LANGUAGE_RULES)).toEqual([
      { word: 'example' },
      { word: 'film' },
      { word: 'multi', match: sub },
      { word: 'sub', match: sub },
    ]);
  });

  it('readItemSignals never reads language words or country names: a title keeps them', () => {
    for (const name of ['The French Film', 'Example Tunisia', 'Example VF', 'فيلم عربي']) {
      const words = readItemSignals(name, CONTENT_LANGUAGE_RULES);
      expect(
        words.every((w) => w.match === undefined),
        name,
      ).toBe(true);
    }
  });
});

describe('versions 3 and 4 (US-72 PR 2c, 2d)', () => {
  const read = (name: string, kind: CatalogueKind = 'movie') =>
    classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  const tags = (name: string, kind?: CatalogueKind) => read(name, kind).tags.join(' ');

  it.each([
    ...['MULTILINGUE', 'MULTILANGUE', 'MULTIAUDIO', 'MULTISUBS', 'Multilingue'],
    ...['MULTISUB', 'MULTI-SUBS', 'Multi Subs'],
  ])('%s says several languages: a code beside it hides nothing', (word) => {
    for (const name of [`DE | ${word}`, `${word} | TR`, `NL • EXAMPLE ${word}`]) {
      expect(tags(name), name).toBe('');
      expect(tags(name, 'live'), name).toBe('');
    }
    expect(tags(`FR | ${word}`)).toBe('fr');
  });

  it('a marker that is denied gives no tag, and its words are left', () => {
    for (const name of [
      ...['أفلام غير مترجمة', 'أفلام [غير مترجم]', 'الأفلام الغير مترجمة', 'Example غير مترجم'],
      ...['مسلسلات غير مدبلجة', 'أفلام غير مترجمة وغير مدبلجة', 'أفلام أجنبية غير مدبلجة'],
    ]) {
      // Not Arabic by its letters either: what isn't subtitled or dubbed is foreign.
      expect(tags(name), name).toBe('');
      expect(tags(name, 'live'), name).toBe('');
    }
    expect(read('FR | غير مترجم')).toMatchObject({ tags: ['fr'], unclaimed: ['غير', 'مترجم'] });
    expect(tags('أفلام عربية غير مترجمة')).toBe('ar');
  });

  it('beside another language, a film’s or a series’ name in Arabic letters is Arabic all the same', () => {
    // Without "not": by the same rule as `مسلسلات تركية`. Decided by the TL (AM-67).
    for (const name of ['TR | غير مترجم', 'مسلسلات تركية غير مدبلجة', 'TR | أفلام غير مترجمة']) {
      expect(tags(name), name).toBe('ar other');
      expect(tags(name, 'series'), name).toBe('ar other');
      expect(tags(name, 'live'), name).toBe('other');
    }
  });

  it('only that marker is: another one of the name counts, and "not" of another part denies none', () => {
    expect(tags('أفلام مترجمة')).toBe('sub');
    expect(tags('أفلام مترجمة وغير مترجمة')).toBe('sub');
    expect(tags('أفلام مدبلجة غير مترجمة')).toBe('dub-ar');
    expect(tags('Example غير | مترجم')).toBe('sub');
    expect(tags('غير مثال مترجم')).toBe('sub');
  });
});
