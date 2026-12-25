// The walls as screens will say them (UI-13b; 05 §4.1, §4.5 to §4.9, §4.14), with the kit's own keys: what
// the layout tests of the laptop's frame and of the TV's measure and draw. Everything named here is invented (the names of
// docs/design/README.md) and the pictures are drawn in this file; the words are the French of docs/05,
// the longer of the two languages. Tests only.
import { LanguageChips, TagChip } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { StageSpec, WallSays, WindowPicture } from './types.ts';
import type { TopSection } from '../types.ts';

const nothing = (): void => undefined;

/** An invented picture: a sky, a hill, a light. */
const drawn = (sky: string, hill: string, light: string, width = 780, height = 439): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="${sky}"/><circle cx="62%" cy="38%" r="13%" fill="${light}"/><ellipse cx="45%" cy="104%" rx="80%" ry="42%" fill="${hill}"/></svg>`,
  )}`;

export const LIGHTHOUSE: WindowPicture = {
  kind: 'backdrop',
  url: drawn('#1b2733', '#2f3f4a', '#ffd28a'),
  seed: 'Le Phare de Brumeval',
};
const POLAR: WindowPicture = {
  kind: 'backdrop',
  url: drawn('#0b2540', '#1f5a78', '#5fe0b0'),
  seed: 'Station Borealis',
};

const PLOT =
  'Une gardienne de phare découvre, dans le journal de bord de son prédécesseur, les traces d’un naufrage que personne au village ne veut raconter. La nuit de la tempête, une lumière répond à la sienne, au large, là où il n’y a plus rien depuis quarante ans, et quelqu’un frappe à la porte.';

export const ARABIC = {
  title: 'منارة الجزيرة البعيدة',
  account: 'بيت العائلة',
  plot: 'تعثر حارسة المنارة في دفتر سلفها على آثار سفينة غارقة لا يريد أحد في القرية أن يتحدث عنها. وفي ليلة العاصفة يجيب ضوء بعيد ضوءها من عرض البحر، حيث لم يعد هناك شيء منذ أربعين سنة، ثم يطرق أحد الباب.',
} as const;

const MORE = 'Plus';

const keys = (...of: readonly (readonly [string, string, ('play' | 'star' | 'refresh')?])[]) => (
  <>
    {of.map(([id, label, icon], i) => (
      <Button
        key={id}
        id={id}
        label={label}
        variant={i === 0 && icon === 'play' ? 'primary' : 'secondary'}
        {...(icon === undefined ? {} : { icon })}
      />
    ))}
    <Button id="more" label={MORE} icon="more" iconOnly />
  </>
);

const chips = (
  <>
    <LanguageChips chips={['FR', 'SUB']} />
    <TagChip text="4K" />
  </>
);

/** A film's page, begun: the fullest wall a film has (05 §4.8). */
const FILM: WallSays = {
  title: isolate('Le Phare de Brumeval'),
  size: 1,
  facts: `2019, 1 h 48, drame, noté 7,4, ${isolate('Maison')}`,
  chips,
  plot: { text: PLOT, lines: 3, onOpen: nothing },
  progress: { at: 0.52, words: '52 min restantes, fin à 22:06' },
  keys: keys(
    ['resume', 'Reprendre', 'play'],
    ['favourite', 'Favori', 'star'],
    ['start', 'Depuis le début', 'refresh'],
  ),
  window: LIGHTHOUSE,
};

/** The same film before anyone has begun it: no thread, and two keys. */
const NOT_BEGUN = {
  title: FILM.title,
  size: 1,
  facts: `2019, 1 h 48, drame, noté 7,4, ${isolate('Maison')}`,
  chips,
  plot: { text: PLOT, lines: 3, onOpen: nothing },
  keys: keys(['play', 'Lire', 'play'], ['favourite', 'Favori', 'star']),
  window: LIGHTHOUSE,
} as const satisfies WallSays;

const SERIES: WallSays = {
  title: isolate('Station Borealis'),
  size: 1,
  facts: [
    `2021, ${isolate('science-fiction')}, noté 8,1, ${isolate('Maison')}`,
    `Épisode 4, ${isolate('La nuit polaire')}, 52 min, fin à 21:32`,
  ],
  chips,
  plot: {
    text: 'L’équipe d’hiver de la station perd le contact avec le continent pour la troisième nuit de suite, et l’antenne se met à recevoir la voix d’un de ses propres techniciens, partie il y a deux ans.',
    lines: 2,
    onOpen: nothing,
  },
  keys: keys(['favourite', 'Favori', 'star']),
  window: POLAR,
};

/** Three accounts, two of them still under the name Salon gave them: their server and a date. */
const THREE_ACCOUNTS = `Salon a essayé ${isolate('provider.example 2026-12-11')}, ${isolate('secours.provider.example 2026-12-12')} et ${isolate('Essai lundi, le compte prêté par les voisins')}. Votre place est gardée, à 56 min.`;

/** A square with the look of a code: fixed, it opens nothing. */
function FixedCode() {
  const cells: string[] = [];
  for (let y = 0; y < 25; y += 1) {
    for (let x = 0; x < 25; x += 1) {
      if ((x * 7 + y * 11 + ((x * y) % 5)) % 3 === 0)
        cells.push(`M${String(x)} ${String(y)}h1v1h-1z`);
    }
  }
  return (
    <svg
      viewBox="-4 -4 33 33"
      style={{ inlineSize: '100%', blockSize: '100%', background: '#fff', color: '#000' }}
      aria-hidden="true"
    >
      <path d={cells.join('')} fill="currentColor" />
    </svg>
  );
}

export interface FrameWall {
  readonly route: StageSpec;
  readonly section: TopSection | null;
  readonly says: WallSays;
}

const FILM_PAGE: StageSpec = { tableTop: 768, light: 'films' };
const FAILURE: StageSpec = { tableTop: 658, light: 'films', lamp: 'low' };

export const WALLS = {
  home: {
    route: { tableTop: 678 },
    section: 'home',
    says: {
      title: isolate('Le Phare de Brumeval'),
      size: 1,
      facts: '2019, 1 h 48, fin à 22:06',
      progress: { at: 0.52 },
      keys: keys(['resume', 'Reprendre', 'play']),
      window: LIGHTHOUSE,
    },
  },
  homeLong: {
    route: { tableTop: 678 },
    section: 'home',
    says: {
      title: isolate('La Grande Traversée des îles du Nord et du Sud'),
      size: 1,
      facts: 'Saison 12, épisode 24, fin à 22:06',
      progress: { at: 0.02 },
      keys: keys(['resume', 'Reprendre', 'play']),
      window: { kind: 'poster', url: drawn('#402030', '#7a3a4c', '#ffcf9a', 300, 450), seed: 'x' },
    },
  },
  films: {
    route: { tableTop: 270 },
    section: 'movies',
    says: {
      title: isolate('Films français'),
      size: 2,
      facts: '214 films',
      keys: keys(['from', 'Depuis : Maison'], ['sort', 'Tri : Ajouts récents']),
    },
  },
  filmsLong: {
    route: { tableTop: 270 },
    section: 'movies',
    says: {
      title: isolate('FR | FILMS FRANÇAIS DES ANNÉES QUATRE-VINGT ET QUATRE-VINGT-DIX'),
      size: 2,
      facts: '1 240 films',
      keys: keys(['from', 'Depuis : Example Backup'], ['sort', 'Tri : Ordre du fournisseur']),
    },
  },
  live: {
    route: { tableTop: 376 },
    section: 'live',
    says: {
      title: isolate('Le grand match du samedi soir'),
      size: 2,
      facts: `${isolate('Football')}, fin à 22:00. Ensuite, ${isolate('Après le match, les réactions et tous les buts de la soirée')}`,
      window: {
        kind: 'plate',
        name: 'Rivage Sport',
        url: drawn('#0f8f5a', '#0b6b45', '#d7f205', 300, 120),
      },
    },
  },
  film: { route: FILM_PAGE, section: null, says: FILM },
  filmArabic: {
    route: FILM_PAGE,
    section: null,
    says: {
      ...FILM,
      title: isolate(ARABIC.title),
      facts: `2019, ${isolate('دراما')}, ${isolate(ARABIC.account)}`,
      plot: { text: ARABIC.plot, lines: 3, onOpen: nothing },
    },
  },
  filmLong: {
    route: FILM_PAGE,
    section: null,
    says: { ...FILM, title: isolate('La Grande Traversée des îles du Nord et du Sud') },
  },
  filmArabicLong: {
    route: FILM_PAGE,
    section: null,
    says: { ...FILM, title: isolate(`${ARABIC.title} ${ARABIC.title}`) },
  },
  filmNotBegun: { route: FILM_PAGE, section: null, says: NOT_BEGUN },
  filmNotBegunArabic: {
    route: FILM_PAGE,
    section: null,
    says: { ...NOT_BEGUN, title: isolate(ARABIC.title) },
  },
  series: { route: { tableTop: 660, light: 'series' }, section: null, says: SERIES },
  seriesLong: {
    route: { tableTop: 660, light: 'series' },
    section: null,
    says: { ...SERIES, title: isolate('La Grande Traversée des îles du Nord et du Sud') },
  },
  failure: {
    route: FAILURE,
    section: null,
    says: {
      title: `${isolate('Le Phare de Brumeval')} ne démarre pas`,
      size: 1,
      sentence: THREE_ACCOUNTS,
      window: { ...LIGHTHOUSE, veiled: true },
    },
  },
  failureArabic: {
    route: FAILURE,
    section: null,
    says: {
      title: `${isolate(ARABIC.title)} ne démarre pas`,
      size: 1,
      sentence: `${isolate(ARABIC.account)} ne répond pas. Votre place est gardée, à 56 min.`,
      window: { ...LIGHTHOUSE, veiled: true },
    },
  },
  receive: {
    route: { tableTop: 768 },
    section: null,
    says: {
      title: 'Sur votre téléphone, ouvrez Salon et saisissez ce code',
      size: 'code',
      code: '482 913',
      facts: 'Valable encore 9:41',
      window: { kind: 'qr', code: <FixedCode />, label: 'Un code à scanner' },
    },
  },
  welcome: {
    route: { tableTop: 768 },
    section: null,
    says: {
      title: 'Bonsoir',
      size: 1,
      sentence: 'Salon n’a encore aucun compte. Votre téléphone peut lui envoyer les vôtres.',
      facts: 'Salon est un lecteur : il n’apporte ni chaîne ni film.',
      window: { kind: 'mark', lit: true },
    },
  },
} as const satisfies Readonly<Record<string, FrameWall>>;
