// The results as the page groups them, the cards that name their accounts, and the status line's words
// (US-37; 05 §4.5, §4.10).
import type { ScopeLine } from '@salon/core/app';
import { beforeAll, describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { groupsOf, twinsOf } from './groups.ts';
import { BACKUP, card, cards, found, MAIN, plain } from './test-support.tsx';
import { lineWords } from './words.ts';

describe('the groups', () => {
  it('stand in one order, channels, films, series, without the empty ones', () => {
    const { cards: some } = found('a', { series: cards('series', 2), live: cards('live', 8) });
    expect(groupsOf(some).map(({ kind, rows }) => [kind, rows])).toEqual([
      ['live', 6],
      ['series', 2],
    ]);
    expect(groupsOf(found('a').cards)).toEqual([]);
  });

  it('a held group that has emptied goes, and the others keep their places', () => {
    const held = groupsOf(
      found('a', { live: cards('live', 1), movie: cards('movie', 1), series: cards('series', 1) })
        .cards,
    );
    const { cards: now } = found('a', { series: cards('series', 1), movie: cards('movie', 4) });
    expect(groupsOf(now, held).map(({ kind, rows }) => [kind, rows])).toEqual([
      ['movie', 1],
      ['series', 1],
    ]);
  });
});

describe('two cards of one title (05 §4.5)', () => {
  it('name their accounts when these differ, whatever the letters’ case', () => {
    const mine = card('movie', '1', { title: 'Example Voyage' });
    const theirs = card('movie', '2', { title: 'EXAMPLE VOYAGE' }, [BACKUP]);
    const other = card('movie', '3');
    expect([...twinsOf([mine, theirs, other])]).toEqual([mine.key, theirs.key]);
  });

  it('don’t within one account: its name would tell nothing', () => {
    const hd = card('live', '1', { title: 'Example' });
    const sd = card('live', '2', { title: 'Example' });
    expect(twinsOf([hd, sd]).size).toBe(0);
  });
});

describe('the status line (05 §4.10)', () => {
  let en: I18n;
  let fr: I18n;
  beforeAll(async () => {
    en = await createI18n({ deviceLanguage: 'en-GB' });
    fr = await createI18n({ deviceLanguage: 'fr-FR' });
  });
  const nickname = (id: unknown): string | undefined => (id === MAIN ? 'Main' : undefined);

  it.each<[ScopeLine, string, string]>([
    [
      { say: 'soon', wait: 'a-minute' },
      'Full search will be ready in about a minute. For now, only categories you’ve opened are searched.',
      'La recherche complète sera prête dans une minute environ. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'soon', wait: 'minutes' },
      'Full search will be ready in a few minutes. For now, only categories you’ve opened are searched.',
      'La recherche complète sera prête dans quelques minutes. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'late', step: 'movie' },
      'Full search is taking longer than usual (reading the films). For now, only categories you’ve opened are searched.',
      'La recherche complète prend plus de temps que d’habitude (lecture des films). Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'late', step: undefined },
      'Full search is taking longer than usual. For now, only categories you’ve opened are searched.',
      'La recherche complète prend plus de temps que d’habitude. Pour l’instant, elle ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'limited' },
      'Search is limited right now. Only categories you’ve opened are searched.',
      'La recherche est limitée en ce moment. Elle ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'soon-for', count: 1, accountId: MAIN },
      'In “Main”, only categories you’ve opened are searched for now.',
      'Dans « Main », la recherche ne porte pour l’instant que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'soon-for', count: 2 },
      'In 2 of your accounts, only categories you’ve opened are searched for now.',
      'Dans 2 de vos comptes, la recherche ne porte pour l’instant que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'limited-for', count: 1, accountId: MAIN },
      'In “Main”, only categories you’ve opened are searched.',
      'Dans « Main », la recherche ne porte que sur les catégories déjà ouvertes.',
    ],
    [
      { say: 'limited-for', count: 3 },
      'In 3 of your accounts, only categories you’ve opened are searched.',
      'Dans 3 de vos comptes, la recherche ne porte que sur les catégories déjà ouvertes.',
    ],
  ])('%o', (line, english, french) => {
    expect(plain(lineWords(line, en.translator.get().t, nickname))).toBe(english);
    expect(plain(lineWords(line, fr.translator.get().t, nickname))).toBe(french);
  });
});
