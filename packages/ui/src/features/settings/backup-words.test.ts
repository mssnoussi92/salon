// What Export and Import library say (US-41 AC1, AC2; 05 §4.12): the plurals in both languages, what
// is left out when there is none of it, and each other thing an import has to say. Made-up names.
import type { BackupExport, ImportRefusal, ImportReport } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { beforeAll, describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { Translator } from '../../i18n/types.ts';
import { exportWords, importWords } from './backup-words.ts';
import { importReport } from './test-support.tsx';

let en: Translator;
let fr: Translator;
beforeAll(async () => {
  en = (await createI18n({ deviceLanguage: 'en-GB' })).translator.get();
  fr = (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get();
});

const GUEST = 'a_guest' as AccountId;
const nickname = (id: AccountId): string => (id === GUEST ? 'Guest room' : '');

/** Bidi isolates dropped, no-break spaces as spaces. */
const plain = (text: string): string =>
  text.replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');

const imported = (translator: Translator, over: Partial<ImportReport>): string[] =>
  importWords({ kind: 'imported', report: importReport(over) }, translator, nickname).map(plain);

const progress = (added: number, updated = 0, watched = 0) => ({ added, updated, watched });

const exported = (translator: Translator, over: Partial<BackupExport>): string[] =>
  exportWords(
    {
      file: 'salon-backup-2026-12-23.json',
      made: {
        bytes: 25,
        favourites: 0,
        progress: 0,
        accounts: 0,
        leftOut: { favourites: 0, progress: 0, pictures: 0 },
        ...over,
      },
    },
    translator,
  ).map(plain);

describe('an import', () => {
  it('says the PRD’s sentence, and its French one', () => {
    const over = { favourites: 12, progress: progress(5) };
    expect(imported(en, over)).toEqual(['Added 12 favourites and 5 resume points.']);
    expect(imported(fr, over)).toEqual(['Salon a ajouté 12 favoris et 5 points de reprise.']);
  });

  it('has the right plurals, and names only what there is', () => {
    expect(imported(en, { favourites: 1, progress: progress(1) })).toEqual([
      'Added 1 favourite and 1 resume point.',
    ]);
    expect(imported(fr, { favourites: 1, progress: progress(1) })).toEqual([
      'Salon a ajouté 1 favori et 1 point de reprise.',
    ]);
    expect(imported(en, { favourites: 2 })).toEqual(['Added 2 favourites.']);
    expect(imported(fr, { progress: progress(1_200) })).toEqual([
      'Salon a ajouté 1 200 points de reprise.',
    ]);
  });

  it('keeps the Watched marks apart from the resume points, and counts the accounts', () => {
    const over = {
      favourites: 3,
      progress: progress(6, 0, 2),
      accounts: { ...importReport().accounts, added: [GUEST] },
    };
    expect(imported(en, over)).toEqual([
      'Added 3 favourites, 4 resume points, 2 Watched marks and 1 account.',
    ]);
    expect(imported(fr, over)).toEqual([
      'Salon a ajouté 3 favoris, 4 points de reprise, 2 marques « Vu » et 1 compte.',
    ]);
  });

  it('says what took the place of an older position', () => {
    expect(imported(en, { progress: progress(0, 2, 1) })).toEqual([
      'Updated 1 resume point and 1 Watched mark.',
    ]);
    expect(imported(fr, { favourites: 1, progress: progress(0, 2) })).toEqual([
      'Salon a ajouté 1 favori.',
      'Salon a mis à jour 2 points de reprise.',
    ]);
    expect(imported(en, { progress: progress(4, 1) })).toEqual([
      'Added 5 resume points.',
      '1 of them is more recent than the one this device had.',
    ]);
    expect(imported(fr, { progress: progress(4, 2) })).toEqual([
      'Salon a ajouté 6 points de reprise.',
      '2 d’entre eux sont plus récents que ceux de cet appareil.',
    ]);
  });

  it('French agrees with what came in: Watched marks alone, or resume points among them', () => {
    expect(imported(fr, { favourites: 1, progress: progress(3, 2, 5) })).toEqual([
      'Salon a ajouté 1 favori et 5 marques « Vu ».',
      '2 d’entre elles sont plus récentes que celles de cet appareil.',
    ]);
    expect(imported(fr, { progress: progress(1, 1, 2) })[1]).toBe(
      '1 d’entre elles est plus récente que celle de cet appareil.',
    );
    expect(imported(fr, { progress: progress(3, 2, 4) })).toEqual([
      'Salon a ajouté 1 point de reprise et 4 marques « Vu ».',
      '2 d’entre eux sont plus récents que ceux de cet appareil.',
    ]);
    expect(imported(en, { progress: progress(3, 2, 5) })[1]).toBe(
      '2 of them are more recent than the ones this device had.',
    );
  });

  it('says nothing is new when nothing changed (AC2: the same file twice)', () => {
    expect(imported(en, {})).toEqual(['Nothing new in this file.']);
    expect(imported(fr, {})).toEqual(['Rien de nouveau dans ce fichier.']);
  });

  it('counts the choices and the settings together, alone too', () => {
    expect(imported(en, { choices: 2, settings: ['display.uiLanguage'] })).toEqual([
      '3 choices changed (languages, categories, sound or settings).',
    ]);
    expect(imported(fr, { settings: ['display.uiLanguage'] })).toEqual([
      '1 choix a changé (langues, catégories, son ou réglages).',
    ]);
  });

  it('says what waits for an account, whose password differs, and that the clocks disagree', () => {
    const over = {
      favourites: 1,
      waiting: { servers: 1, favourites: 1, progress: 2 },
      accounts: { ...importReport().accounts, otherPassword: [GUEST] },
      clocksApart: true,
    };
    expect(imported(en, over)).toEqual([
      'Added 1 favourite.',
      '3 items need an account this device doesn’t have. They show once you add that account.',
      '“Guest room” has another password in the file. This device keeps its own.',
      'This device’s clock and the file’s don’t agree, so the file only filled in what was missing.',
    ]);
    expect(imported(fr, { ...over, waiting: { servers: 1, favourites: 1, progress: 0 } })).toEqual([
      'Salon a ajouté 1 favori.',
      '1 élément attend un compte absent de cet appareil. Il s’affichera une fois ce compte ajouté.',
      'Le mot de passe de « Guest room » est différent dans le fichier. Cet appareil garde le sien.',
      'L’horloge de cet appareil et celle du fichier ne s’accordent pas : le fichier a seulement complété ce qui manquait.',
    ]);
  });

  it('refused: each reason, always with "Nothing was changed"', () => {
    const say = (translator: Translator, why: ImportRefusal) =>
      importWords({ kind: 'refused', why }, translator, nickname).map(plain);
    expect(say(en, 'not-salon')).toEqual(['This file isn’t a Salon backup. Nothing was changed.']);
    expect(say(fr, 'not-salon')).toEqual([
      'Ce fichier n’est pas une sauvegarde de Salon. Rien n’a été modifié.',
    ]);
    for (const why of ['too-large', 'not-salon', 'newer', 'damaged'] as const) {
      expect(say(en, why)).toHaveLength(1);
      expect(say(en, why)[0]).toContain('Nothing was changed.');
      expect(say(fr, why)[0]).toContain('Rien n’a été modifié.');
    }
  });
});

describe('an export', () => {
  it('names the file and counts what it holds', () => {
    expect(exported(en, { favourites: 12, progress: 1, accounts: 2 })).toEqual([
      'salon-backup-2026-12-23.json is ready, with 12 favourites, 1 title started or watched and 2 accounts. Look for it in your downloads.',
    ]);
    expect(exported(fr, { favourites: 1, progress: 5 })).toEqual([
      'salon-backup-2026-12-23.json est prêt, avec 1 favori et 5 titres commencés ou vus. Regardez dans vos téléchargements.',
    ]);
  });

  it('an empty library still has the languages and the settings', () => {
    expect(exported(en, {})[0]).toContain('ready, with your languages and settings.');
    expect(exported(fr, {})[0]).toContain('prêt, avec vos langues et vos réglages.');
  });

  it('says what had no room in 5 MB', () => {
    const over = { favourites: 9, leftOut: { favourites: 0, progress: 1, pictures: 40 } };
    expect(exported(en, over)[1]).toBe(
      'The file stops at 5 MB. Left out: 1 title started or watched and 40 pictures.',
    );
    expect(exported(fr, over)[1]).toBe(
      'Le fichier s’arrête à 5 Mo. Il y manque 1 titre commencé ou vu et 40 images.',
    );
    const pictures = { leftOut: { favourites: 0, progress: 0, pictures: 40 } };
    expect(exported(fr, pictures)[1]).toBe('Le fichier s’arrête à 5 Mo. Il y manque 40 images.');
  });
});
