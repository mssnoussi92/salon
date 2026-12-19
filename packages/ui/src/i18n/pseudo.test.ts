import { describe, expect, it } from 'vitest';
import { isolate } from './bidi.ts';
import { en } from './en.ts';
import { pseudoCatalogue, pseudoText } from './pseudo.ts';

/** The text between the brackets, without the filler. */
const accentedPart = (pseudo: string, original: string) => pseudo.slice(1, 1 + original.length);

describe('pseudoText (US-61 AC1: accents, +35 %)', () => {
  it('accents every letter and leaves the rest as it is', () => {
    expect(accentedPart(pseudoText('Try again'), 'Try again')).toBe('Ţŕý áĝáîñ');
    expect(accentedPart(pseudoText('1 h, 2/3!'), '1 h, 2/3!')).toBe('1 ĥ, 2/3!');
    expect(pseudoText('Try again')).not.toMatch(/Try|again/);
  });

  it('brackets the text and makes it at least 35 % longer', () => {
    for (const text of [
      'OK',
      'Salon',
      'Staging',
      'Try again',
      'This screen didn’t load.',
      'x'.repeat(300),
    ]) {
      const pseudo = pseudoText(text);
      expect(pseudo.startsWith('[')).toBe(true);
      expect(pseudo.endsWith(']')).toBe(true);
      expect(pseudo.length).toBeGreaterThanOrEqual(Math.ceil(text.length * 1.35));
    }
    expect(pseudoText('Try again')).toBe('[Ţŕý áĝáîñ o]');
    expect(pseudoText('Staging')).toBe('[Šţáĝîñĝ ]');
    expect(pseudoText('Save and continue')).toBe('[Šáṽé áñð çöñţîñûé one]');
    expect(pseudoText('')).toBe('');
  });

  it('leaves provider text isolated by a message as the provider wrote it', () => {
    const pseudo = pseudoText(`Replace details for “${isolate('Trial Monday')}”`);
    expect(pseudo).toContain(isolate('Trial Monday'));
    expect(pseudo.startsWith('[Ŕéþļáçé ðéţáîļš ƒöŕ “')).toBe(true);
  });
});

describe('pseudoCatalogue', () => {
  const pseudo = pseudoCatalogue(en);

  it('has the same keys; strings and the results of functions are rewritten', () => {
    expect(Object.keys(pseudo)).toEqual(Object.keys(en));
    expect(pseudo['shell.screen.retry']).toBe(pseudoText(en['shell.screen.retry']));
  });

  it('leaves the format building blocks alone, so dates and numbers stay readable', () => {
    expect(pseudo['format.time']).toBe(en['format.time']);
    expect(pseudo['format.datetime']('Tue 8 Dec', '21:40')).toBe('Tue 8 Dec, 21:40');
  });

  it('rewrites what a message function returns', () => {
    const replace = (name: string) => `Replace details for “${isolate(name)}”`;
    const catalogue = { ...en, 'test.replace': replace };
    const pseudoReplace = (pseudoCatalogue(catalogue) as typeof catalogue)['test.replace'];
    expect(pseudoReplace('Trial Monday')).toBe(pseudoText(replace('Trial Monday')));
  });
});
