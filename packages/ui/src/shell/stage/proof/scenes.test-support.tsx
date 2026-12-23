// PROOF ONLY (UI-13b design): the screens of docs/briefs/UI-13b.md §3 as screens are, each a component
// that calls the hooks with fixed data and draws its own part of the table. Everything named here is
// invented (the names of docs/design/README.md), the pictures are drawn in this file, and the words
// are the French of docs/05, because French is the longer of the two languages. Tests only.
import type { ComponentChildren } from 'preact';
import { useControl } from '../../../components/control.ts';
import { Icon, type IconName } from '../../../icons/index.ts';
import { FocusZone } from '../../focus/index.ts';
import type { TopSection } from '../../types.ts';
import type { StageLamp, StageSpec, WindowPicture } from '../types.ts';
import { useNoticeLine, useStage, useWall } from '../use-stage.ts';
import styles from './proof.module.css';

const nothing = (): void => undefined;

/** The keys' words, in one place because a view never holds a literal (US-61 AC1). */
const WORDS = {
  from: 'De : tous',
  sort: 'Tri : récents',
  more: 'Plus',
  resume: 'Reprendre',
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

/** A key of the kit's kind: an icon, a word. */
export function Key(props: {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
}) {
  const ref = useControl(props.id, {});
  return (
    <button ref={ref} type="button" class={styles.key}>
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

export function Home() {
  useNoticeLine({
    icon: 'clock',
    text: 'Essai lundi se termine dans 5 h',
    onOpen: nothing,
  });
  useWall({
    title: 'Station Borealis',
    size: 1,
    facts: 'Saison 2, épisode 4, fin à 21:32',
    window: POLAR,
  });
  return <Cards />;
}

export function LiveTv() {
  useWall({
    title: 'Le grand match du samedi soir',
    size: 2,
    facts:
      'Football, fin à 22:00. Ensuite, Après le match, les réactions et tous les buts de la soirée',
    window: {
      kind: 'plate',
      name: 'Rivage Sport',
      url: drawn('#0f8f5a', '#0b6b45', '#d7f205', 300, 120),
    },
  });
  return <Cards />;
}

export function Films() {
  useWall({
    title: 'Le Phare de Brumeval',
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

export function Film(props: { readonly picture?: WindowPicture }) {
  useWall({
    title: 'Le Phare de Brumeval',
    size: 1,
    facts: '2019, 1 h 48, drame, noté 7,4, Maison',
    chips: (
      <>
        <Chip text="FR" />
        <Chip text="VOST" />
      </>
    ),
    plot: {
      text: 'Une gardienne de phare découvre, dans le journal de bord de son prédécesseur, les traces d’un naufrage que personne au village ne veut raconter. La nuit de la tempête, une lumière répond à la sienne, au large, là où il n’y a plus rien depuis quarante ans, et quelqu’un frappe à la porte.',
      lines: 3,
      onOpen: nothing,
    },
    window: props.picture ?? LIGHTHOUSE,
  });
  return (
    <Keys>
      <Key id="play" label={WORDS.resume} icon="play" />
      <Key id="favourite" label={WORDS.favourite} icon="star" />
      <Key id="more" label={WORDS.more} icon="more" />
    </Keys>
  );
}

export function Series(props: { readonly title?: string }) {
  useWall({
    title: props.title ?? 'Station Borealis',
    size: 1,
    facts: [
      '2021, science-fiction, noté 8,1, Maison',
      'Épisode 4, La nuit polaire, 52 min, fin à 21:32',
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

export function Receive() {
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

export function Welcome(props: { readonly lit?: boolean }) {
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
export const THREE_ACCOUNTS =
  'Salon a essayé provider.example 2026-12-11, secours.provider.example 2026-12-12 et Essai lundi, le compte prêté par les voisins. Votre place est gardée, à 56 min.';

export function Failure(props: { readonly lamp: StageLamp }) {
  useStage({ tableTop: 658, light: 'films', lamp: props.lamp });
  useWall({
    title: 'Le Phare de Brumeval ne démarre pas',
    size: 1,
    sentence: THREE_ACCOUNTS,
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
  /** What its RouteDef says before the chunk is there. */
  readonly route: StageSpec | null;
  readonly routeSection: string | null;
  /** The section lit in the top line; null one level down, where only the clock stands. */
  readonly topLine: TopSection | null;
  readonly view: () => ComponentChildren;
}

const scene = (
  name: string,
  route: StageSpec | null,
  routeSection: string | null,
  topLine: TopSection | null,
  view: () => ComponentChildren,
): Scene => ({ name, route, routeSection, topLine, view });

const POSTER: WindowPicture = {
  kind: 'poster',
  url: drawn('#402030', '#7a3a4c', '#ffcf9a', 300, 450),
  seed: 'Le Phare de Brumeval',
};

export const SCENES = {
  home: scene('home', { tableTop: 678 }, 'home', 'home', () => <Home />),
  live: scene('live', { tableTop: 376 }, 'live', 'live', () => <LiveTv />),
  film: scene('film', { tableTop: 768 }, 'movies', null, () => <Film />),
  series: scene('series', { tableTop: 660 }, 'series', null, () => <Series />),
  // Everything a wall can hold at once, its title on two lines.
  seriesFull: scene('series-full', { tableTop: 660 }, 'series', null, () => (
    <Series title={LONG_SERIES} />
  )),
  receive: scene('receive', { tableTop: 768 }, null, null, () => <Receive />),
  welcome: scene('welcome', { tableTop: 768 }, null, null, () => <Welcome />),
  // The player's route: the picture fills the screen, `off`, until the failure asks for its stage.
  failureFull: scene('failure-full', { tableTop: 744, light: 'off' }, 'movies', null, () => (
    <Failure lamp="full" />
  )),
  failureLow: scene('failure-low', { tableTop: 744, light: 'off' }, 'movies', null, () => (
    <Failure lamp="low" />
  )),
  failureFaint: scene('failure-faint', { tableTop: 744, light: 'off' }, 'movies', null, () => (
    <Failure lamp="faint" />
  )),
  films: scene('films', { tableTop: 270 }, 'movies', 'movies', () => <Films />),
  filmPoster: scene('film-poster', { tableTop: 768 }, 'movies', null, () => (
    <Film picture={POSTER} />
  )),
  filmIcon: scene('film-icon', { tableTop: 768 }, 'movies', null, () => (
    <Film picture={{ kind: 'icon', icon: 'wifi-off' }} />
  )),
  filmOrnament: scene('film-ornament', { tableTop: 768 }, 'movies', null, () => (
    <Film picture={{ kind: 'ornament', seed: 'Le Phare de Brumeval' }} />
  )),
  welcomeNoServer: scene('welcome-no-server', { tableTop: 768 }, null, null, () => (
    <Welcome lit={false} />
  )),
} as const;
