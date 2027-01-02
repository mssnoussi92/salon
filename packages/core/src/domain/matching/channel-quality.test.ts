// A channel's quality is no part of what it is (CHORE-NAMES-21; ADR-0020 §2.2): a row for each way that
// providers write one. Invented names only.
import { describe, expect, it } from 'vitest';
import type { ItemKind } from '../catalogue.ts';
import { foldWords } from '../text/normalise.ts';
import { cardMatchOf } from './card.ts';
import { compareItems } from './compare.ts';
import { itemFactsOf } from './item-facts.ts';
import { MATCH_RULES } from './rules.ts';

const keyOf = (name: string, kind: ItemKind = 'live'): string | null =>
  itemFactsOf({ kind, name }, [])?.key ?? null;

describe('a channel in another quality is the same channel', () => {
  it.each([
    // As before.
    ...['HD', 'FHD', 'UHD', '4K', '8K', 'SD', 'HEVC', 'H265', '1080p', '2160p', '50FPS', 'HDR'],
    ...['(HD)', '[FHD]', '.HD', '_FHD', 'HD+', 'Backup', 'FHD | HEVC'],
    // Raised letters, small capitals and letters in another style.
    ...['ᴴᴰ', 'ᵁᴴᴰ', 'ᶠᴴᴰ', '⁴ᴷ', '⁸ᴷ', 'ᴿᴬᵂ', 'ʰᵉᵛᶜ', '⁶⁰ᶠᵖˢ', '¹⁰⁸⁰ᵖ', 'ᴴᴰ⁺', '⁽ᴴᴰ⁾'],
    ...['ʜᴅ', 'ꜰʜᴅ', 'ʀᴀᴡ', '𝗛𝗗', '𝟒𝐊', 'ＨＤ', '🅷🅳'],
    // The number alone.
    ...['1080', '2160', '3840', '3840p', '480p', '576p', '720i', '720p', '480i', '576i', '١٠٨٠'],
    // A number that a list may reach by counting, beside another quality word alone.
    ...['720 HD', 'HD 720', '480 SD', '576 RAW', 'FULL HD 720', '⁷²⁰ ᴴᴰ', 'HD 480 RAW'],
    // Two words.
    ...[
      'FULL HD',
      'Ultra HD',
      'SUPER HD',
      'FULL-HD',
      'ᶠᵁᴸᴸ ᴴᴰ',
      '60 FPS',
      '50 fps',
      'H.264',
      'H.265',
    ],
    // As the last word, or beside another one.
    ...['RAW', 'LQ', 'HQ', 'LOW', 'RAW HD', 'HD RAW', '(RAW)', 'LOW HQ', 'FULL HD RAW 60 FPS'],
  ])('Channel A %s', (quality) => {
    expect(keyOf(`Channel A ${quality}`)).toBe('channel a');
    expect(keyOf(`FR: Channel A ${quality}`)).toBe('channel a');
  });

  it('with the raised letters right after the name', () => {
    expect(keyOf('Channel Aᴴᴰ')).toBe('channel a');
    expect(keyOf('Channel 1⁴ᴷ')).toBe('channel 1');
  });

  it('with the quality before the end', () => {
    expect(keyOf('Channel A HD 2')).toBe('channel a 2');
    expect(keyOf('Channel A RAW HD 2')).toBe('channel a 2');
    expect(keyOf('1080 Channel A')).toBe('channel a');
    expect(keyOf('Channel A FULL HD Kids')).toBe('channel a kids');
  });

  it('is a sure match', () => {
    const [plain, raised] = ['FR: Channel A', '|FR| CHANNEL A ᶠᴴᴰ'].map((name) =>
      itemFactsOf({ kind: 'live', name }, []),
    );
    expect(plain && raised && compareItems(plain, raised)).toBe('exact');
  });
});

describe('what stays another channel', () => {
  it.each([
    ['Channel A 1', 'channel a 1'],
    ['Channel A 2 ᴴᴰ', 'channel a 2'],
    ['Channel A +1', 'channel a 1'],
    ['Channel A ⁺¹', 'channel a 1'],
    ['Channel A² HD', 'channel a 2'],
    ['Channel 1081', 'channel 1081'],
    // Alone, they may count the channels of a list (the orchestrator's decision).
    ['Event 480', 'event 480'],
    ['Event 576', 'event 576'],
    ['FR: Event 720', 'event 720'],
    ['Event 720 Extra HD', 'event 720 extra'],
    ['Channel A France', 'channel a france'],
    ['Channel A ᶠᴿ', 'channel a fr'],
    ['Channel A VIP', 'channel a vip'],
    ['Channel A Kids 1080', 'channel a kids'],
    ['Channel A Full', 'channel a full'],
    ['Channel A Super Sport HD', 'channel a super sport'],
    ['Channel A 60', 'channel a 60'],
    // In front of the name, or between two words of it, such a word may be the name.
    ['Raw Channel HD', 'raw channel'],
    ['Channel Low Lands HD', 'channel low lands'],
    ['HQ Channel A', 'hq channel a'],
  ])('%s', (name, key) => {
    expect(keyOf(name)).toBe(key);
  });
});

describe('a name that is only a quality', () => {
  it.each(['4K', 'HD', 'ᴴᴰ', '1080', 'HD 1080', 'FHD | 2160', 'FR: 4K'])('%s: no key', (name) => {
    expect(keyOf(name)).toBeNull();
  });

  // A word that may be a name goes only when another one is left.
  it.each([
    ['RAW', 'raw'],
    ['LOW HD', 'low'],
    ['Super HD', 'super'],
    ['ULTRA HD 1080', 'ultra'],
    ['60 FPS', '60 fps'],
    ['HD 720', '720'],
  ])('%s: the word that may be its name', (name, key) => {
    expect(keyOf(name)).toBe(key);
  });
});

describe('films and series', () => {
  it.each(['Raw', 'Low', 'LQ', 'HQ', '1080', '720', '480', '3840p', '60 FPS', 'Full', 'H.264'])(
    'keep %s: it may be their title',
    (word) => {
      for (const kind of ['movie', 'series'] as const) {
        expect(keyOf(`Larkhollow ${word}`, kind)).toBe(
          ['larkhollow', ...foldWords(word)].join(' '),
        );
      }
    },
  );

  it('lose what no title has: raised letters, and two words of which the second is HD', () => {
    for (const quality of ['ᴴᴰ', '⁴ᴷ', 'ʜᴅ', 'FULL HD', 'Ultra HD', 'SUPER HD', 'ᴴᴰ 1080p']) {
      expect(keyOf(`Larkhollow ${quality}`, 'movie'), quality).toBe('larkhollow');
      expect(keyOf(`Larkhollow ${quality}`, 'series'), quality).toBe('larkhollow');
    }
  });

  it('a title that is the first of the two words stays, with its year', () => {
    expect(itemFactsOf({ kind: 'movie', name: 'Ultra HD (1991)' }, [])).toMatchObject({
      key: 'ultra',
      year: 1991,
    });
    expect(itemFactsOf({ kind: 'movie', name: 'Super HD', year: 2010 }, [])).toMatchObject({
      key: 'super',
      year: 2010,
    });
  });

  it("a sequel's raised number is a number", () => {
    expect(keyOf('Larkhollow²', 'movie')).toBe('larkhollow 2');
  });

  it('a card reads them as before, and without the raised letters that its title keeps', () => {
    const cardOf = (title: string) =>
      cardMatchOf({ kind: 'movie', name: title, title, year: 2021 }, [])?.key;
    expect(cardOf('Larkhollow')).toBe('movie|larkhollow|2021');
    expect(cardOf('Larkhollow 1080')).toBe('movie|larkhollow 1080|2021');
    expect(cardOf('Larkhollow Raw')).toBe('movie|larkhollow raw|2021');
    expect(cardOf('Larkhollow ᴴᴰ')).toBe('movie|larkhollow|2021');
  });
});

describe('the words are data', () => {
  const { qualityWords, versionWords, qualityPairs, live } = MATCH_RULES;

  it('each folded already, once', () => {
    const words = [
      ...[...qualityWords, ...versionWords, ...live.qualityWords],
      ...[...live.besideWords, ...live.lastWords],
    ];
    for (const word of words) expect(foldWords(word), word).toEqual([word]);
    expect(new Set(words).size).toBe(words.length);
    const pairs = [...qualityPairs, ...live.qualityPairs];
    for (const pair of pairs) expect(foldWords(pair).join(' '), pair).toBe(pair);
    for (const pair of pairs) expect(pair.split(' '), pair).toHaveLength(2);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});
