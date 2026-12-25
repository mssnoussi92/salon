// PROOF ONLY (UI-13b design; docs/briefs/UI-13b.md §3 "Proof that the API is large enough"): the shell's
// side of the stage, small, for the browser test beside it. It reads the stage's stores and nothing
// else of a screen, so what it can draw is what the types can say. Never imported by the app; the
// frames of DESIGN.md §9 are the real views, and take its tests as they come.
import type { ImageUse } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import type { FocusEngine } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { cx, useControl } from '../../../components/control.ts';
import { Ornament } from '../../../components/ornament.tsx';
import { InitialsTile } from '../../../components/plate.tsx';
import { Thread } from '../../../components/thread.tsx';
import { lineDir } from '../../../i18n/bidi.ts';
import { Icon } from '../../../icons/index.ts';
import { AppContextProvider, useImagePipeline } from '../../context.ts';
import { FocusProvider, FocusScope, FocusZone } from '../../focus/index.ts';
import { screenScope } from '../../navigation.ts';
import type { AppContext, TopSection } from '../../types.ts';
import { useStore } from '../../use-store.ts';
import type { Stage, StageControl, WallSays, WindowPicture } from '../types.ts';
import {
  createWindowModel,
  pictureKey,
  pictureUrl,
  type WindowModel,
  type WindowPictures,
} from '../window-model.ts';
import styles from './proof.module.css';

/** The wall's words name it. */
const UNLABELLED = 'none';

/** Between the notice (-0.5) and the screen (0) in the engine's root column (DESIGN.md §5). */
const WALL_ORDER = -0.25;
const TOP_SCOPE = 'header';

const USE: Readonly<Partial<Record<WindowPicture['kind'], ImageUse>>> = {
  backdrop: 'backdrop',
  poster: 'detail-poster',
  plate: 'logo',
};

/** The `<img>` that loads is the one that is shown: its own `load`, then its own `decode()`. */
function QueuedPicture(props: {
  readonly picture: WindowPicture;
  readonly url: string;
  readonly model: WindowModel;
}) {
  const images = useImagePipeline();
  const { model, url } = props;
  const key = pictureKey(props.picture);
  const src = images.urlFor(url, USE[props.picture.kind] ?? 'backdrop');
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = ref.current;
    if (img === null) return undefined;
    if (images.failed(src)) {
      model.failed(key);
      return undefined;
    }
    const failed = (): void => model.failed(key);
    const loaded = (): void => {
      img.decode().then(() => model.arrived(key), failed);
    };
    img.addEventListener('load', loaded);
    img.addEventListener('error', failed);
    const cancel = images.load(img, src);
    return () => {
      img.removeEventListener('load', loaded);
      img.removeEventListener('error', failed);
      cancel();
    };
  }, [images, model, key, src]);
  return (
    <img
      ref={ref}
      class={props.picture.kind === 'plate' ? styles.logo : styles.image}
      alt=""
      decoding="async"
    />
  );
}

function PictureContent({
  picture,
  model,
}: {
  readonly picture: WindowPicture;
  readonly model: WindowModel;
}) {
  const url = pictureUrl(picture);
  if (url !== undefined) return <QueuedPicture picture={picture} url={url} model={model} />;
  switch (picture.kind) {
    case 'plate':
      return <InitialsTile name={picture.name} />;
    case 'ornament':
      return <Ornament title={picture.seed} label={UNLABELLED} />;
    case 'mark':
      return (
        <div class={styles.mark}>
          <div class={cx(styles.markDot, picture.lit && styles.isLit)} />
          <div class={styles.markArch} />
        </div>
      );
    case 'icon':
      return <Icon name={picture.icon} size="feature" />;
    case 'qr':
      return (
        <div class={styles.codeBox} role="img" aria-label={picture.label}>
          {picture.code}
        </div>
      );
    default:
      return null;
  }
}

const KIND_CLASS: Readonly<Partial<Record<WindowPicture['kind'], string | undefined>>> = {
  poster: styles.poster,
  plate: styles.plate,
  qr: styles.code,
  icon: styles.windowIcon,
};

/**
 * The lamp and the window. The window takes the shape of what stands in it, not of what the words
 * name: a code's is narrower. The words don't move.
 */
function Back(props: {
  readonly model: WindowModel;
  readonly shown: boolean;
  readonly veiled: boolean;
}) {
  const { model } = props;
  const pictures = useStore(model.pictures);
  const layers = (['under', 'on', 'coming'] as const satisfies readonly (keyof WindowPictures)[])
    .map((place) => ({ place, picture: pictures[place] }))
    .filter((layer): layer is typeof layer & { picture: WindowPicture } => layer.picture !== null);
  return (
    <div class={styles.back} data-window={(pictures.on ?? pictures.coming)?.kind}>
      <div class={styles.lamp} data-part="lamp" />
      {props.shown && (
        <div class={styles.windowPlace}>
          <div class={styles.window} data-part="window">
            <div class={styles.pane}>
              {layers.map(({ place, picture }) => (
                <div
                  key={pictureKey(picture)}
                  data-picture={place}
                  class={cx(
                    styles.picture,
                    KIND_CLASS[picture.kind],
                    place === 'coming' ? styles.isComing : styles.isOn,
                  )}
                >
                  <PictureContent picture={picture} model={model} />
                </div>
              ))}
              {props.veiled && <div class={styles.veil} data-part="veil" />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 05 §2.4, and DESIGN.md §7 for the step in the middle: the largest of these the title holds in. */
const TITLE_STEPS = [styles.isWall1, styles.isWall2, styles.isDisplay];

function Title(props: { readonly says: WallSays; readonly top: Stage['tableTop'] }) {
  const { title, size } = props.says;
  const series = props.top === 660;
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || size === 'code') return;
    const steps = size === 1 ? TITLE_STEPS : TITLE_STEPS.slice(1);
    for (const [i, step] of steps.entries()) {
      const last = i === steps.length - 1;
      // One line in a section and, but for its smallest size, on a series' page.
      const oneLine = size === 2 || (series && !last);
      el.className = cx(styles.title, step, oneLine && styles.isOneLine);
      // By whole lines: a glyph's own box (1.185 em in Rubik) is taller than these line heights.
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (el.scrollHeight - el.clientHeight < line / 2) break;
    }
  }, [title, size, series]);
  return (
    <h1
      ref={ref}
      dir={lineDir(title)}
      class={cx(styles.title, size === 'code' && styles.isSmall)}
      data-part="title"
    >
      {title}
    </h1>
  );
}

function Plot({ plot }: { readonly plot: NonNullable<WallSays['plot']> }) {
  const ref = useControl('plot', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={styles.plot}
      data-lines={plot.lines}
      data-part="plot"
      // On the box that cuts it, not on a part inside: its ellipsis falls at the text's own end.
      dir="auto"
      onClick={plot.onOpen}
    >
      {plot.text}
    </button>
  );
}

/** The thread, and its words beside it: they carry the value, the thread is hidden from readers. */
function Progress({ progress }: { readonly progress: NonNullable<WallSays['progress']> }) {
  const { at, words } = progress;
  return (
    <div class={cx(styles.threadLine, words !== undefined && styles.hasWords)}>
      <div class={styles.thread} data-part="thread">
        <Thread at={at} size="player" />
      </div>
      {words !== undefined && (
        <p class={styles.threadWords} dir={lineDir(words)} data-part="thread-words">
          {words}
        </p>
      )}
    </div>
  );
}

/** The wall's words and its zone. Its scope is inside the screen's, so Back gives its focus back. */
function Words(props: {
  readonly says: WallSays;
  readonly top: Stage['tableTop'];
  readonly scope: string;
}) {
  const { says, top } = props;
  const inline = top === 270;
  const facts = typeof says.facts === 'string' ? [says.facts] : (says.facts ?? []);
  // Over a series' two lines of facts, under a film's one (05 §4.8, §4.9).
  const first = !inline && facts.length > 1;
  const chips = says.chips !== undefined && (
    <div class={cx(styles.chips, !inline && styles.isOwnLine)} data-part="chips">
      {says.chips}
    </div>
  );
  return (
    <FocusScope scope={`${props.scope}/wall`} order={WALL_ORDER}>
      <FocusZone
        id="says"
        layout="column"
        rememberLast={false}
        defaultChild={says.keys === undefined ? 'plot' : 'keys'}
        class={cx(
          styles.words,
          says.plot !== undefined && styles.isFull,
          inline && styles.isInline,
        )}
      >
        <Title says={says} top={top} />
        {says.size === 'code' && (
          <p class={styles.code6} data-part="code">
            {says.code}
          </p>
        )}
        {says.sentence !== undefined && (
          <p class={styles.sentence} dir={lineDir(says.sentence)} data-part="sentence">
            {says.sentence}
          </p>
        )}
        {first && chips}
        {facts.map((line, i) => (
          <div
            key={i}
            class={cx(styles.factsLine, says.sentence !== undefined && styles.isSmallPrint)}
          >
            <p class={styles.facts} dir={lineDir(line)} data-part="facts">
              {line}
            </p>
          </div>
        ))}
        {!first && chips}
        {says.plot !== undefined && <Plot plot={says.plot} />}
        {says.progress !== undefined && <Progress progress={says.progress} />}
        {says.keys !== undefined && (
          <FocusZone id="keys" layout="row" order={1} class={styles.keys}>
            {says.keys}
          </FocusZone>
        )}
      </FocusZone>
    </FocusScope>
  );
}

const SECTIONS: readonly (readonly [TopSection, string])[] = [
  ['home', 'Accueil'],
  ['live', 'Direct'],
  ['movies', 'Films'],
  ['series', 'Séries'],
  ['settings', 'Réglages'],
];

function Section(props: { readonly id: TopSection; readonly name: string; readonly on: boolean }) {
  const ref = useControl(`tab.${props.id}`, {});
  return (
    <button ref={ref} type="button" class={styles.tab} aria-current={props.on ? 'page' : undefined}>
      {props.name}
    </button>
  );
}

function TopLine({ section }: { readonly section: TopSection | null }) {
  return (
    <div class={styles.top}>
      {section !== null && (
        <FocusScope scope={TOP_SCOPE} order={-1}>
          <FocusZone id="tabs" layout="row" rememberLast={false} defaultChild={`tab.${section}`}>
            {SECTIONS.map(([id, name]) => (
              <Section key={id} id={id} name={name} on={id === section} />
            ))}
          </FocusZone>
        </FocusScope>
      )}
      <span class={styles.clock}>{'21:14'}</span>
    </div>
  );
}

function Frame(props: {
  readonly stage: StageControl;
  readonly clock: Clock;
  readonly section: TopSection | null;
  readonly scope: string;
  readonly children: ComponentChildren;
}) {
  const { stage, clock } = props;
  const now = useStore(stage.now);
  const says = useStore(stage.parts.wall);
  const notice = useStore(stage.parts.notice);
  const model = useMemo(() => createWindowModel({ wall: stage.parts.wall, clock }), [stage, clock]);
  useLayoutEffect(() => () => model.dispose(), [model]);
  // The two attributes that pick one of the light's variants (tokens.css), as touch/light.tsx does.
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    Object.assign(dataset, { light: now.light, lamp: now.lamp });
    return () => {
      delete dataset.light;
      delete dataset.lamp;
    };
  }, [now]);
  const picture = says?.window;
  return (
    <div class={styles.stage} data-top={now.tableTop}>
      <Back model={model} shown={picture !== undefined} veiled={picture?.veiled === true} />
      <TopLine section={props.section} />
      {/* On Home's first row only: Up reaches it from there, and there the title leaves it room. */}
      {notice !== null && now.tableTop === 678 && (
        <button type="button" class={styles.notice} data-part="notice" onClick={notice.onOpen}>
          <Icon name={notice.icon} />
          <span dir={lineDir(notice.text)}>{notice.text}</span>
        </button>
      )}
      {says !== null && <Words says={says} top={now.tableTop} scope={props.scope} />}
      <main class={styles.table} data-part="table">
        <FocusScope scope={props.scope}>{props.children}</FocusScope>
      </main>
    </div>
  );
}

export interface DrawingProps {
  /** With `stage`: the hooks of the scene write into it. */
  readonly context: AppContext;
  readonly engine: FocusEngine;
  readonly stage: StageControl;
  readonly clock: Clock;
  readonly section: TopSection | null;
  /** The screen on show: another key is another screen, as in the shell. */
  readonly screen: number;
  readonly children: ComponentChildren;
}

/** One screen on its stage. */
export function Drawing(props: DrawingProps) {
  const scope = screenScope(props.screen);
  return (
    <AppContextProvider value={props.context}>
      <FocusProvider engine={props.engine}>
        <Frame stage={props.stage} clock={props.clock} section={props.section} scope={scope}>
          <div key={props.screen}>{props.children}</div>
        </Frame>
      </FocusProvider>
    </AppContextProvider>
  );
}
