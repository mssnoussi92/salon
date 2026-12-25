// PROOF ONLY (UI-13b design): the screens of docs/briefs/UI-13b.md §3 as screens are, each a component
// that calls the hooks with fixed data and draws its own part of the table. Everything named here is
// invented (the names of docs/design/README.md), the pictures are drawn in this file, and the words
// are the French of docs/05, because French is the longer of the two languages. What would come from a
// provider or the user goes through `isolate()`, as types.ts asks. Tests only.
import type { ComponentChildren } from 'preact';
import { cx, useControl } from '../../../components/control.ts';
import { isolate } from '../../../i18n/bidi.ts';
import { Icon, type IconName } from '../../../icons/index.ts';
import { FocusZone } from '../../focus/index.ts';
import type { TopSection } from '../../types.ts';
import type { StageLamp, StageSpec, WallSays, WindowPicture } from '../types.ts';
import { useNoticeLine, useStage, useWall } from '../use-stage.ts';
import styles from './proof.module.css';

const nothing = (): void => undefined;

/** The keys' words, in one place because a view never holds a literal (US-61 AC1). */
const WORDS = {
  from: 'De : tous',
  sort: 'Tri : récents',
  more: 'Plus',
  resume: 'Reprendre',
  resumeFrom: 'Reprendre à 56:00',
  startOver: 'Depuis le début',
  favourite: 'Favori',
  typeInstead: 'Saisir les informations à la place',
  receive: 'Recevoir depuis mon téléphone',
  typeHere: 'Saisir ici',
  about: 'À propos',
  source: 'Choisir la source',
  retry: 'Réessayer',
} as const;

/** An invented picture: a sky, a hill, a light. */
const drawn = (sky: string, hill: string, light: string, width = 780, height = 439): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${sky}"/><circle cx="62%" cy="38%" r="13%" fill="${light}"/><ellipse cx="45%" cy="104%" rx="80%" ry="42%" fill="${hill}"/></svg>`,
  )}`;

const POLAR: WindowPicture = {
  kind: 'backdrop',
  url: drawn('#0b2540', '#1f5a78', '#5fe0b0'),
  seed: 'Station Borealis',
};
const LIGHTHOUSE: WindowPicture = {
  kind: 'backdrop',
  url: drawn('#1b2733', '#2f3f4a', '#ffd28a'),
  seed: 'Le Phare de Brumeval',
};

/** A key of the kit's kind: an icon, a word. `desk`: at the laptop's size. */
function Key(props: {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  /** Its accessible name, when it says more than its word. */
  readonly name?: string;
  readonly desk?: boolean;
}) {
  const ref = useControl(props.id, {});
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.key, props.desk === true && styles.isDesk)}
      aria-label={props.name}
    >
      {props.icon !== undefined && <Icon name={props.icon} />}
      <span>{props.label}</span>
    </button>
  );
}

function Chip({ text }: { readonly text: string }) {
  return <span class={styles.chip}>{text}</span>;
}

function Keys({ children }: { readonly children: ComponentChildren }) {
  return (
    <FocusZone id="keys" layout="row" class={styles.row}>
      {children}
    </FocusZone>
  );
}

function Card({ index }: { readonly index: number }) {
  const ref = useControl(`card-${index}`, {});
  return <button ref={ref} type="button" class={styles.card} aria-label={`${index}`} />;
}

function Cards() {
  return (
    <FocusZone id="row" layout="row" class={styles.row}>
      {[1, 2, 3, 4].map((index) => (
        <Card key={index} index={index} />
      ))}
    </FocusZone>
  );
}

export function Home(props: { readonly account?: string }) {
  useNoticeLine({
    icon: 'clock',
    text: `${isolate(props.account ?? 'Essai lundi')} se termine dans 5 h`,
    onOpen: nothing,
  });
  useWall({
    title: isolate('Station Borealis'),
    size: 1,
    facts: 'Saison 2, épisode 4, fin à 21:32',
    window: POLAR,
  });
  return <Cards />;
}

/** The laptop's Home, at the TV's sizes: the latest film, its thread, two keys of its own (05 §4.5). */
function HomeLaptop() {
  useWall({
    title: isolate('Le Phare de Brumeval'),
    size: 1,
    facts: '2019, 1 h 48, fin à 22:06',
    progress: { at: 0.52 },
    keys: (
      <>
        <Key id="resume" label={WORDS.resume} name={WORDS.resumeFrom} icon="play" desk />
        <Key id="more" label={WORDS.more} icon="more" desk />
      </>
    ),
    window: LIGHTHOUSE,
  });
  return <Cards />;
}

function LiveTv() {
  useWall({
    title: isolate('Le grand match du samedi soir'),
    size: 2,
    facts: `${isolate('Football')}, fin à 22:00. Ensuite, ${isolate('Après le match, les réactions et tous les buts de la soirée')}`,
    window: {
      kind: 'plate',
      name: 'Rivage Sport',
      url: drawn('#0f8f5a', '#0b6b45', '#d7f205', 300, 120),
    },
  });
  return <Cards />;
}

function Films() {
  useWall({
    title: isolate('Le Phare de Brumeval'),
    size: 2,
    facts: '2019, 1 h 48, noté 7,4',
    chips: <Chip text="FR" />,
    keys: (
      <>
        <Key id="from" label={WORDS.from} />
        <Key id="sort" label={WORDS.sort} />
        <Key id="more" label={WORDS.more} icon="more" />
      </>
    ),
  });
  return <Cards />;
}

/** What a provider says of a film, and the account it is in. */
interface FilmWords {
  readonly title: string;
  /** Many providers give none. */
  readonly length?: string;
  readonly genre: string;
  readonly account: string;
  readonly plot: string;
}

const BRUMEVAL: FilmWords = {
  title: 'Le Phare de Brumeval',
  length: '1 h 48',
  genre: 'drame',
  account: 'Maison',
  plot: 'Une gardienne de phare découvre, dans le journal de bord de son prédécesseur, les traces d’un naufrage que personne au village ne veut raconter. La nuit de la tempête, une lumière répond à la sienne, au large, là où il n’y a plus rien depuis quarante ans, et quelqu’un frappe à la porte.',
};

/**
 * The same in Arabic, invented too ("The lighthouse of the far island"), and without its length: the
 * first letter of its line of facts is then an Arabic one.
 */
export const ARABIC: FilmWords = {
  title: 'منارة الجزيرة البعيدة',
  genre: 'دراما',
  account: 'بيت العائلة',
  plot: 'تعثر حارسة المنارة في دفتر سلفها على آثار سفينة غارقة لا يريد أحد في القرية أن يتحدث عنها. وفي ليلة العاصفة يجيب ضوء بعيد ضوءها من عرض البحر، حيث لم يعد هناك شيء منذ أربعين سنة، ثم يطرق أحد الباب، ولا أثر لقدم على الرمل حول المنارة، ولا قارب عند الرصيف القديم.',
};

/** What a film's wall says on the TV and on the laptop alike. */
const filmWall = (words: FilmWords, window: WindowPicture) =>
  ({
    title: isolate(words.title),
    size: 1,
    facts: [
      '2019',
      ...(words.length === undefined ? [] : [words.length]),
      isolate(words.genre),
      'noté 7,4',
      isolate(words.account),
    ].join(', '),
    chips: (
      <>
        <Chip text="FR" />
        <Chip text="VOST" />
      </>
    ),
    plot: {
      text: words.plot,
      lines: 3,
      onOpen: nothing,
    },
    window,
  }) satisfies WallSays;

export function Film(props: { readonly picture?: WindowPicture; readonly words?: FilmWords }) {
  useWall(filmWall(props.words ?? BRUMEVAL, props.picture ?? LIGHTHOUSE));
  return (
    <Keys>
      <Key id="play" label={WORDS.resume} icon="play" />
      <Key id="favourite" label={WORDS.favourite} icon="star" />
      <Key id="more" label={WORDS.more} icon="more" />
    </Keys>
  );
}

/**
 * The laptop's film page, begun, at the TV's sizes: the TV's wall, with the thread, its words and the
 * keys on it, under the plot (05 §4.8). The fullest wall a film has.
 */
function FilmLaptop() {
  useWall({
    ...filmWall(BRUMEVAL, LIGHTHOUSE),
    progress: { at: 0.52, words: '52 min restantes, fin à 22:06' },
    keys: (
      <>
        <Key id="resume" label={WORDS.resume} name={WORDS.resumeFrom} icon="play" desk />
        <Key id="favourite" label={WORDS.favourite} icon="star" desk />
        <Key id="start" label={WORDS.startOver} icon="refresh" desk />
        <Key id="more" label={WORDS.more} icon="more" desk />
      </>
    ),
  });
  return <Cards />;
}

function Series(props: { readonly title?: string }) {
  useWall({
    title: isolate(props.title ?? 'Station Borealis'),
    size: 1,
    facts: [
      `2021, ${isolate('science-fiction')}, noté 8,1, ${isolate('Maison')}`,
      `Épisode 4, ${isolate('La nuit polaire')}, 52 min, fin à 21:32`,
    ],
    chips: (
      <>
        <Chip text="FR" />
        <Chip text="VOST" />
      </>
    ),
    plot: {
      text: 'L’équipe d’hiver de la station perd le contact avec le continent pour la troisième nuit de suite, et l’antenne se met à recevoir la voix d’un de ses propres techniciens, partie il y a deux ans.',
      lines: 2,
      onOpen: nothing,
    },
    keys: (
      <>
        <Key id="favourite" label={WORDS.favourite} icon="star" />
        <Key id="more" label={WORDS.more} icon="more" />
      </>
    ),
    window: POLAR,
  });
  return <Cards />;
}

/** Two lines at `type-display`, the smallest a series' title gets (05 §4.9). */
const LONG_SERIES = 'La Grande Traversée des îles du Nord et du Sud';

/** A square with the look of a code: fixed, it opens nothing. */
function FixedCode() {
  const cells: string[] = [];
  for (let y = 0; y < 25; y += 1) {
    for (let x = 0; x < 25; x += 1) {
      if ((x * 7 + y * 11 + ((x * y) % 5)) % 3 === 0) cells.push(`M${x} ${y}h1v1h-1z`);
    }
  }
  return (
    <svg viewBox="-4 -4 33 33" class={styles.codeBox} aria-hidden="true">
      <path d={cells.join('')} fill="currentColor" />
    </svg>
  );
}

function Receive() {
  useWall({
    title: 'Sur votre téléphone, ouvrez Salon et saisissez ce code',
    size: 'code',
    code: '482 913',
    facts: 'Valable encore 9:41',
    window: {
      kind: 'qr',
      code: <FixedCode />,
      label: 'Un code à scanner avec votre téléphone',
    },
  });
  return (
    <Keys>
      <Key id="type" label={WORDS.typeInstead} icon="edit" />
    </Keys>
  );
}

function Welcome(props: { readonly lit?: boolean }) {
  useWall({
    title: 'Bonsoir',
    size: 1,
    sentence: 'Salon n’a encore aucun compte. Votre téléphone peut lui envoyer les vôtres.',
    facts: 'Salon est un lecteur : il n’apporte ni chaîne ni film.',
    window: { kind: 'mark', lit: props.lit ?? true },
  });
  return (
    <Keys>
      <Key id="receive" label={WORDS.receive} />
      <Key id="type" label={WORDS.typeHere} />
      <Key id="about" label={WORDS.about} />
    </Keys>
  );
}

/** Three accounts, two of them still under the name Salon gave them: their server and a date. */
export const THREE_ACCOUNTS = `Salon a essayé ${isolate('provider.example 2026-12-11')}, ${isolate('secours.provider.example 2026-12-12')} et ${isolate('Essai lundi, le compte prêté par les voisins')}. Votre place est gardée, à 56 min.`;

function Failure(props: {
  readonly lamp: StageLamp;
  readonly title?: string;
  readonly sentence?: string;
}) {
  useStage({ tableTop: 658, light: 'films', lamp: props.lamp });
  useWall({
    title: `${isolate(props.title ?? BRUMEVAL.title)} ne démarre pas`,
    size: 1,
    sentence: props.sentence ?? THREE_ACCOUNTS,
    window: { ...LIGHTHOUSE, veiled: true },
  });
  return (
    <Keys>
      <Key id="source" label={WORDS.source} />
      <Key id="retry" label={WORDS.retry} icon="refresh" />
      <Key id="more" label={WORDS.more} icon="more" />
    </Keys>
  );
}

export interface Scene {
  readonly name: string;
  /**
   * What the shell gives the stage for its route, before the chunk is there: the RouteDef's `stage`,
   * with the light its `touchLight` names, once for every device (DESIGN.md §3).
   */
  readonly route: StageSpec | null;
  /** The shell's `navigation.section`: null on a detail page, in the player and on the forms. */
  readonly routeSection: TopSection | null;
  /** The section lit in the top line; null one level down, where only the clock stands. */
  readonly topLine: TopSection | null;
  readonly view: () => ComponentChildren;
}

const scene = (
  name: string,
  route: StageSpec | null,
  routeSection: TopSection | null,
  topLine: TopSection | null,
  view: () => ComponentChildren,
): Scene => ({ name, route, routeSection, topLine, view });

const POSTER: WindowPicture = {
  kind: 'poster',
  url: drawn('#402030', '#7a3a4c', '#ffcf9a', 300, 450),
  seed: 'Le Phare de Brumeval',
};

/** The routes one level down: `touchLight` says `films`, `series`, `player` (DESIGN.md §3). */
const FILM_PAGE: StageSpec = { tableTop: 768, light: 'films' };
const SERIES_PAGE: StageSpec = { tableTop: 660, light: 'series' };
/** The player's: the picture fills the screen, `off`, until a failure asks for its stage. */
const PLAYER: StageSpec = { tableTop: 744, light: 'off' };

export const SCENES = {
  home: scene('home', { tableTop: 678 }, 'home', 'home', () => <Home />),
  homeLaptop: scene('home-laptop', { tableTop: 678 }, 'home', 'home', () => <HomeLaptop />),
  live: scene('live', { tableTop: 376 }, 'live', 'live', () => <LiveTv />),
  film: scene('film', FILM_PAGE, null, null, () => <Film />),
  filmLaptop: scene('film-laptop', FILM_PAGE, null, null, () => <FilmLaptop />),
  filmArabic: scene('film-arabic', FILM_PAGE, null, null, () => <Film words={ARABIC} />),
  series: scene('series', SERIES_PAGE, null, null, () => <Series />),
  // Everything a wall can hold at once, its title on two lines.
  seriesFull: scene('series-full', SERIES_PAGE, null, null, () => <Series title={LONG_SERIES} />),
  receive: scene('receive', { tableTop: 768 }, null, null, () => <Receive />),
  welcome: scene('welcome', { tableTop: 768 }, null, null, () => <Welcome />),
  failureFull: scene('failure-full', PLAYER, null, null, () => <Failure lamp="full" />),
  failureLow: scene('failure-low', PLAYER, null, null, () => <Failure lamp="low" />),
  failureFaint: scene('failure-faint', PLAYER, null, null, () => <Failure lamp="faint" />),
  failureArabic: scene('failure-arabic', PLAYER, null, null, () => (
    <Failure
      lamp="low"
      title={ARABIC.title}
      sentence={`${isolate(ARABIC.account)} ne répond pas. Votre place est gardée, à 56 min.`}
    />
  )),
  films: scene('films', { tableTop: 270 }, 'movies', 'movies', () => <Films />),
  filmPoster: scene('film-poster', FILM_PAGE, null, null, () => <Film picture={POSTER} />),
  filmIcon: scene('film-icon', FILM_PAGE, null, null, () => (
    <Film picture={{ kind: 'icon', icon: 'wifi-off' }} />
  )),
  filmOrnament: scene('film-ornament', FILM_PAGE, null, null, () => (
    <Film picture={{ kind: 'ornament', seed: 'Le Phare de Brumeval' }} />
  )),
  welcomeNoServer: scene('welcome-no-server', { tableTop: 768 }, null, null, () => (
    <Welcome lit={false} />
  )),
} as const;
