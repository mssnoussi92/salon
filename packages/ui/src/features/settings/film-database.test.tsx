// About → Film database (CMP-06; US-73 AC6; 05 §4.12): there with a key on the home server, and
// nothing at all without one, in the three layouts; TMDB's notice word for word; the focus.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasFilmDatabase } from './film-database.ts';
import {
  LICENCES_BODY,
  settle,
  startSettings,
  stopSettings,
  sync,
  type SettingsHarness,
  type SettingsOptions,
} from './test-support.tsx';
import logo from './tmdb-logo.svg';

afterEach(stopSettings);

/** As TMDB's terms have it (CMP-06 §9), written out again: a change of the code's must fail here. */
const NOTICE =
  'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

const saying = (tmdbKey: string) =>
  vi.fn(() => Promise.resolve<unknown>({ status: 'ok', tmdbKey }));

const about = (options: SettingsOptions = {}): Promise<SettingsHarness> =>
  startSettings({
    open: '/about',
    licences: () => Promise.resolve(LICENCES_BODY),
    health: saying('present'),
    ...options,
  });

const card = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-focus-id$="/about.films"]');
const lines = (): string[] => [...(card()?.querySelectorAll('p') ?? [])].map((p) => p.textContent);

describe('hasFilmDatabase', () => {
  it.each([
    ['present', true],
    ['refused', true],
    ['missing', false],
    ['later', false],
  ])('%s: %s', (tmdbKey, has) => {
    expect(hasFilmDatabase({ tmdbKey })).toBe(has);
  });

  it.each([[null], [undefined], ['present'], [{}], [{ status: 'ok' }]])('%j: no', (body) => {
    expect(hasFilmDatabase(body)).toBe(false);
  });
});

describe('with a key on the home server', () => {
  it.each(['tv', 'desktop', 'touch'] as const)(
    '%s: the last of About, the notice as it is',
    async (uiMode) => {
      await about({ uiMode });
      expect(lines()).toEqual([
        'Film database',
        'When your provider leaves out the year, the genre or the rating of a film or a series, your home server asks this database. It sends only the title, its year or its TMDB number, or the actor’s. When someone opens the page of a film, a series or an actor, it asks for the actors too: their names, their roles and their photos. It doesn’t save them, and takes no other picture and no other text. TMDB then learns which page was opened in your home and when, but not by whom. It is the one exception to what is said above: nothing else goes to anyone but your provider and your home server.',
        NOTICE,
        'www.themoviedb.org',
      ]);
      expect(card()?.parentElement?.lastElementChild).toBe(card());
      // TMDB's logo, named, at the end of the title's line.
      const images = document.querySelectorAll<HTMLImageElement>('main img');
      expect(images).toHaveLength(1);
      expect(images[0]?.getAttribute('src')).toBe(logo);
      expect(images[0]?.alt).toBe('TMDB');
      expect(images[0]?.hasAttribute('style')).toBe(false);
      expect(images[0]?.previousElementSibling?.textContent).toBe('Film database');
      expect(images[0]?.nextElementSibling).toBeNull();
      // Text, not a link.
      expect(document.querySelector('main a')).toBeNull();
    },
  );

  it.each(['tv', 'desktop', 'touch'] as const)(
    '%s: the same with a key that is refused',
    async (uiMode) => {
      await about({ uiMode, health: saying('refused') });
      expect(lines()).toContain(NOTICE);
      expect(card()?.querySelectorAll('img[alt="TMDB"]')).toHaveLength(1);
    },
  );

  it('in French, with the notice still in English and marked so', async () => {
    await about({ uiMode: 'touch', locale: 'fr-FR' });
    expect(lines()).toEqual([
      'Base de films',
      'Quand votre fournisseur n’indique pas l’année, le genre ou la note d’un film ou d’une série, votre serveur de la maison interroge cette base. Il n’envoie que le titre, son année ou son numéro TMDB, ou celui de l’acteur. Quand quelqu’un ouvre la page d’un film, d’une série ou d’un acteur, il demande aussi les acteurs : leurs noms, leurs rôles et leurs photos. Il ne les enregistre pas, et ne prend aucune autre image ni aucun autre texte. TMDB apprend alors quelle page a été ouverte chez vous et quand, mais pas par qui. C’est la seule exception à ce qui est dit plus haut : tout le reste ne va qu’à votre fournisseur et à votre serveur de la maison.',
      NOTICE,
      'www.themoviedb.org',
    ]);
    expect(card()?.querySelector('[lang="en"]')?.textContent).toBe(NOTICE);
  });

  it('TV: Down from the licences reaches it, OK does nothing, and Back leaves the pane', async () => {
    const s = await about({ uiMode: 'tv', open: '/settings' });
    s.press('down');
    s.press('down');
    await settle();
    s.press('right');
    expect(s.focused()).toBe('about.licences');
    s.press('down');
    expect(s.focused()).toBe('about.films');
    expect(s.active()).toBe(card());
    s.press('ok');
    await settle();
    expect(card()).not.toBeNull();
    s.press('up');
    expect(s.focused()).toBe('about.licences');
    s.press('down');
    s.press('back');
    expect(s.focused()).toBe('section.about');
  });

  it('keeps a place for the focus when the layout changes', async () => {
    const s = await about({ uiMode: 'tv', width: 412, open: '/settings' });
    s.press('down');
    s.press('down');
    await settle();
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('about.films');
    // The phone's list has the section only.
    sync(() => void s.ui.choose('touch'));
    expect(s.focused()).toBe('section.about');
  });

  it('asks once for a screen, and shows at once on the next one', async () => {
    const health = saying('present');
    const s = await about({ uiMode: 'tv', open: '/settings', health });
    expect(health).not.toHaveBeenCalled();
    for (const key of ['down', 'down', 'up', 'down'] as const) s.press(key);
    await settle();
    expect(health).toHaveBeenCalledOnce();
    health.mockReturnValue(new Promise(() => undefined));
    await s.open('/about');
    expect(health).toHaveBeenCalledTimes(2);
    expect(card()).not.toBeNull();
  });

  it('leaves the focus where it is when the answer comes', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const s = await about({
      uiMode: 'tv',
      health: () => new Promise((resolve) => (answer = resolve)),
    });
    expect(card()).toBeNull();
    expect(s.focused()).toBe('about.licences');
    answer({ tmdbKey: 'present' });
    await settle();
    expect(card()).not.toBeNull();
    expect(s.focused()).toBe('about.licences');
  });
});

describe('without a key', () => {
  /** About's whole content, as a build without any of this has it. */
  const plain = async (uiMode: 'tv' | 'desktop' | 'touch'): Promise<string> => {
    const s = await startSettings({
      uiMode,
      open: '/about',
      licences: () => Promise.resolve(LICENCES_BODY),
    });
    const html = s.host.innerHTML;
    stopSettings();
    return html;
  };

  it.each(['tv', 'desktop', 'touch'] as const)('%s: nothing at all', async (uiMode) => {
    const before = await plain(uiMode);
    for (const health of [
      saying('missing'),
      () => Promise.resolve({ status: 'ok' }),
      () => Promise.resolve(null),
      () => Promise.reject(new Error('timeout')),
    ]) {
      const s = await about({ uiMode, health });
      expect(s.host.innerHTML).toBe(before);
      stopSettings();
    }
  });

  it('asks again after no answer, and goes when the key was taken away', async () => {
    const health = saying('present').mockRejectedValueOnce(new Error('timeout'));
    const s = await about({ uiMode: 'tv', open: '/settings', health });
    s.press('down');
    s.press('down');
    await settle();
    expect(card()).toBeNull();
    s.press('up');
    s.press('down');
    await settle();
    expect(card()).not.toBeNull();
    health.mockResolvedValue({ status: 'ok' });
    await s.open('/about');
    expect(card()).toBeNull();
  });
});
