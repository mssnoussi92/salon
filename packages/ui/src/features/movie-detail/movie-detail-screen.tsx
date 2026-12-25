// Film detail (S12; US-27; 05 §3.1–§3.5, §4.8, §4.14, §4.15, §5.4, §5.8). One page, two layout
// families (05 P1):
// - Wide (TV, desktop, a tablet 900 px wide or more, 05 §3.5): ‹ Back; the poster at the inline
//   start; beside it the title, the meta line, the tags, the action row, the plot (4 lines on TV,
//   with More when cut), the credits and the raw provider name; the backdrop behind the page at
//   30 % under a scrim once `get_vod_info` returns one and its image has loaded.
// - Compact (the phone, a narrow window): ‹ Back, the backdrop (or the poster, centred, while it
//   loads or when it fails) at the top, then the same words and a full-width first action, the
//   page scrolling as a whole.
// What the list knew shows at once (AC1); the details fill their places as they arrive, the plot
// area holding a 4-line skeleton until then, so nothing jumps. A missing field is left out (AC3).
// ☆ Favourite (US-39) follows Play in the action row: Right · OK from Play (05 §5.9). With a
// resume point (US-40 AC2) the row reads **▶ Resume from 42:10** · ☆ Favourite · ↺ Start over ·
// ⋯ (05 §4.8), the progress line ("42 min of 1 h 52 min") under it, and ⋯ More holds "Remove from
// Continue watching" (AC4). The playability badge (US-28) ends the tags line ("MKV · May not play on
// this device"), and where the route says the film won't play here the first action reads **Try here
// anyway**, which still plays it in the app. On the desktop (US-45a) ⋯ More offers **Copy stream
// link**, on an Android phone or tablet (US-45d) **Open in another app**, and where the route puts
// it first (AVI, raw TS, DTS, a format that failed here) it leads the row instead, Try here anyway
// after ☆ Favourite. The tags line starts with every language chip (US-29a, 05 §4.18:
// "[ FR ] [ Sub ]    MULTI   4K"), and a subtitled film whose container's subtitles this device
// can't show says so under the actions (US-44 AC9). "Open in VLC" (US-45c) and the CHiQ's bridge
// (US-45b) take the same places.
// Focus (05 §5.4): ‹ Back · actions · More (or the panel); Play, Resume or Try here anyway first.
import type { ItemSummary, LanguageChip } from '@salon/core/domain';
import type { ExternalKind, UiMode } from '@salon/core/ports';
import type { VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { LanguageChips, PlayabilityBadge, TagChip } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { ErrorPanel } from '../../components/feedback.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { accountScreen, useAccountName } from '../../shell/account-page.tsx';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { takenOff } from '../browse/raw-name.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { clockOf } from '../player/time.ts';
import { appKindOf, opensApp } from '../stream-link/kinds.ts';
import { openInApp } from '../stream-link/open-in-app.tsx';
import { openStreamLink } from '../stream-link/stream-link.tsx';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { FavouriteButton } from './favourite-button.tsx';
import { creditsOf, metaOf, rawNameOf, tagsOf, type Credits } from './meta.ts';
import {
  createMovieDetailModel,
  type DetailState,
  type MovieDetailModel,
} from './movie-detail-model.ts';
import styles from './movie-detail.module.css';
import { MoreButton } from './more-menu.tsx';
import { badgeProps, type Playable } from './playability.ts';
import type { ResumePoint } from './resume.ts';
import type { Handoff, MovieDetailDeps } from './types.ts';

const { visuallyHidden } = UTILITY_CLASSES;

/** The detail poster's and the backdrop's sizes in CSS px, written on their `<img>` (05 §2.11). */
const POSTER = { width: 342, height: 513 } as const;
const BACKDROP = { width: 1280, height: 720 } as const;

/** Two columns from this width (05 §3.5: "Detail pages use the desktop two-column layout once the width is 900 or more"). */
const WIDE_QUERY = '(min-width: 900px)';

/** Whether the window is wide enough for two columns; it follows a resize. The series page's too. */
export function useWideFits(): boolean {
  return useMediaQuery(WIDE_QUERY, true);
}

const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

/**
 * ‹ Back at the top start, in every mode (05 §4.8 wireframes; §5.4: Up from the actions); on the
 * phone layout ⋯ More at its end (`end`), as 05's phone wireframe draws it.
 */
function TopLine(props: { readonly model: MovieDetailModel; readonly end?: VNode | false }) {
  const { t } = useTranslator();
  return (
    <FocusZone id="top" layout="row" order={0} defaultChild="back" class={styles.top}>
      <Button
        id="back"
        label={t('movie.back')}
        icon="back"
        variant="ghost"
        onPress={() => props.model.back()}
      />
      {props.end}
    </FocusZone>
  );
}

/**
 * What this device offers for the film besides playing it here, each opened at the press with
 * the warning while it is due: "Copy stream link" (US-45a, the desktop: the link, asked for then)
 * and "Open in another app" (US-45d, an Android phone or tablet: the film handed over then).
 */
interface ExternalActions {
  readonly copyLink?: () => void;
  readonly openApp?: () => void;
}

function useExternal(
  model: MovieDetailModel,
  item: ItemSummary | null,
  playable: Playable | null,
): ExternalActions {
  const { overlays, clock } = useApp();
  if (item === null || playable === null) return {};
  const warned = { title: item.title, warning: model.linkWarning, now: () => clock.now() };
  const app = appKindOf(playable.external);
  const copy = playable.external.includes('copy-link');
  return {
    ...(copy
      ? {
          copyLink: () =>
            openStreamLink(overlays, { ...warned, resolve: () => model.resolveLink() }),
        }
      : {}),
    ...(app === undefined
      ? {}
      : { openApp: () => openInApp(overlays, { ...warned, open: () => model.openApp(app) }) }),
  };
}

/** The other app the route puts first, where a screen draws it (US-45a, US-45d); else null. */
function leadKind(playable: Playable | null): ExternalKind | null {
  const lead = playable?.lead ?? null;
  return lead === 'copy-link' || opensApp(lead) ? lead : null;
}

/** The first action's focus ID: the other app the route puts first (US-45a, US-45d), else Play. */
const firstAction = (playable: Playable | null): string =>
  leadKind(playable) === null ? 'play' : 'external';

/**
 * ⋯ More (05 §4.8): "Open in another app" (US-45d) or "Copy stream link" (US-45a) where the device
 * offers it and it isn't the first action already, and "Remove from Continue watching" while the
 * film has a resume point, which turns Resume back into Play (US-40 AC4). Last in the action row;
 * on the phone layout at the end of ‹ Back's line (`ghost`), where 05 puts it and where the row
 * under Resume has no room for it. Absent when it would hold nothing.
 */
function FilmMore(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly ghost: boolean;
}) {
  const { model, item } = props;
  const point = useStore(model.resume);
  const playable = useStore(model.playable);
  const external = useExternal(model, item, playable);
  const lead = leadKind(playable);
  const copyLink = lead === 'copy-link' ? undefined : external.copyLink;
  const openApp = opensApp(lead) ? undefined : external.openApp;
  if (point === null && copyLink === undefined && openApp === undefined) return null;
  return (
    <MoreButton
      menu="movie-more"
      title={item?.title ?? ''}
      first={firstAction(playable)}
      {...(openApp === undefined ? {} : { openApp })}
      {...(copyLink === undefined ? {} : { copyLink })}
      {...(point === null ? {} : { remove: () => model.removeFromContinue() })}
      ghost={props.ghost}
    />
  );
}

/** The poster from the list, at once (AC1); a skeleton while nothing is known. Also US-33's. */
export function Poster(props: {
  readonly item: ItemSummary | null;
  readonly class?: string | undefined;
}) {
  const { item } = props;
  return (
    <div class={cx(styles.poster, props.class)}>
      {item === null ? (
        <span class={styles.posterSkeleton}>
          <Skeleton class={styles.fill} />
        </span>
      ) : (
        <Artwork
          name={item.title}
          src={item.image}
          shape="poster"
          use="detail-poster"
          width={POSTER.width}
          height={POSTER.height}
        />
      )}
    </div>
  );
}

/** What a backdrop's `<img>` did: loading (a timeout, which fires nothing, stays here), loaded, failed. */
type BackdropLoad = 'waiting' | 'loaded' | 'failed';

/**
 * A backdrop that shows only once its image has loaded (05 §4.8). Until then, and for good when it
 * fails (an error, the pipeline's timeout, a URL that failed earlier), what lies under it stays: the
 * phone's poster, the plain page on TV. The art box's initials tile never shows, not
 * even under the image's fade-in: the sheet shows the `<img>` alone, and only once loaded. A failed
 * backdrop leaves the page. `load` and `error` don't bubble, so the layer hears them in the capture
 * phase (added here: Preact names an `onLoadCapture` after the element's `onload`, which some test
 * DOMs lack). Its users key it by URL: a new backdrop starts hidden.
 */
function BackdropLayer(props: {
  readonly name: string;
  readonly src: string;
  /** Where the layer sits: behind the page (wide) or over the phone's poster. */
  readonly class: string | undefined;
  readonly imageClass?: string | undefined;
}) {
  const [load, setLoad] = useState<BackdropLoad>('waiting');
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = ref.current;
    if (layer === null) return undefined;
    const ended = (event: Event): void => setLoad(event.type === 'load' ? 'loaded' : 'failed');
    layer.addEventListener('load', ended, true);
    layer.addEventListener('error', ended, true);
    return () => {
      layer.removeEventListener('load', ended, true);
      layer.removeEventListener('error', ended, true);
    };
  }, []);
  if (load === 'failed') return null;
  return (
    <div ref={ref} class={cx(props.class, load === 'loaded' && styles.shown)} aria-hidden="true">
      <div class={props.imageClass}>
        <Artwork
          name={props.name}
          src={props.src}
          shape="wide"
          use="backdrop"
          width={BACKDROP.width}
          height={BACKDROP.height}
          class={styles.backdropArt}
        />
      </div>
    </div>
  );
}

/**
 * TV and the unfolded Fold: the backdrop behind the whole page at 30 %, under a scrim (05 §4.8, §4.9).
 * Never on the laptop: the page is the table there (UI-13b), and a picture belongs in the wall's window.
 */
export function Backdrop({ name, src }: { readonly name: string; readonly src: string }) {
  if (useUiMode() === 'desktop') return null;
  return (
    <BackdropLayer
      key={src}
      name={name}
      src={src}
      class={styles.backdrop}
      imageClass={styles.backdropImage}
    />
  );
}

/**
 * The phone's top (05 §4.8, §4.9 phone): the poster centred, and the backdrop over it once its
 * image has loaded. A backdrop still loading, or one that failed, leaves the poster.
 */
export function Hero({
  item,
  backdrop,
}: {
  readonly item: ItemSummary | null;
  readonly backdrop?: string;
}) {
  return (
    <div class={styles.hero} aria-hidden="true">
      <div class={styles.heroFill}>
        <Poster item={item} class={styles.heroPoster} />
      </div>
      {item !== null && backdrop !== undefined && (
        <BackdropLayer
          key={backdrop}
          name={item.title}
          src={backdrop}
          class={styles.heroBackdrop}
        />
      )}
    </div>
  );
}

/**
 * "2021 · 1 h 42 min · ★ 7.2 · Drama, Comedy": only the parts that are known (AC3); with two or
 * more saved accounts it ends with the account the page reads, "· Backup" (05 §4.8, US-69).
 */
function MetaLine({
  item,
  state,
}: {
  readonly item: ItemSummary | null;
  readonly state: DetailState;
}) {
  const { t, format } = useTranslator();
  const account = useAccountName();
  const meta = metaOf(item, detailOf(state));
  const parts: (readonly [string, VNode])[] = [];
  if (meta.year !== undefined) parts.push(['year', <span>{String(meta.year)}</span>]);
  if (meta.durationMs !== undefined) {
    parts.push(['duration', <span>{format.duration(meta.durationMs)}</span>]);
  }
  if (meta.rating !== undefined) {
    const value = format.number(meta.rating);
    parts.push([
      'rating',
      <span>
        <span aria-hidden="true">{t('movie.rating', value)}</span>
        <span class={visuallyHidden}>{t('movie.rating.name', value)}</span>
      </span>,
    ]);
  }
  if (meta.genre !== undefined) {
    parts.push(['genre', <bdi dir="auto">{meta.genre}</bdi>]);
  }
  if (account !== null) parts.push(['account', <bdi dir="auto">{account}</bdi>]);
  if (parts.length === 0) return null;
  return (
    <p class={styles.meta}>
      {parts.map(([key, part], i) => (
        <span key={key} class={styles.metaPart}>
          {i > 0 && (
            <span class={styles.separator} aria-hidden="true">
              ·
            </span>
          )}
          {part}
        </span>
      ))}
    </p>
  );
}

/**
 * The chips line (05 §4.8, §4.18): every language chip first (US-29a: "[ FR ] [ Sub ]"), then
 * after a gap the other tags the clean title removed (`MULTI`, `4K`; US-29 AC3) in tertiary words,
 * then the playability badge (US-28: "MKV · Plays in VLC", an icon and words). Three kinds, three
 * parts, so they don't mix. Absent while it holds nothing.
 */
function TagLine(props: {
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly chips: readonly LanguageChip[];
  readonly playable: Playable | null;
}) {
  const { t } = useTranslator();
  const { chips, item } = props;
  const tags = tagsOf(item === null ? [] : takenOff(item).tags, detailOf(props.state));
  const badge = badgeProps(t, props.playable);
  if (chips.length === 0 && tags.length === 0 && badge === null) return null;
  return (
    <p class={styles.tags}>
      {chips.length > 0 && (
        <span class={styles.tagPart}>
          <LanguageChips chips={chips} />
        </span>
      )}
      {tags.length > 0 && (
        <span class={styles.tagPart}>
          {tags.map((tag) => (
            <span key={tag} class={styles.tag}>
              <TagChip text={tag} />
            </span>
          ))}
        </span>
      )}
      {badge !== null && (
        <span class={cx(styles.tagPart, styles.badge)}>
          <PlayabilityBadge {...badge} />
        </span>
      )}
    </p>
  );
}

/** The first action's words: Play, Resume from 42:10, or Try here anyway (US-28, 05 §4.8). */
function useFirstLabel(point: ResumePoint | null, playable: Playable | null): string {
  const { t } = useTranslator();
  if (playable?.tryHere === true) return t('movie.try');
  return point === null ? t('movie.play') : t('movie.resume', clockOf(point.atSec));
}

/**
 * The action row (05 §4.8), first is focused: ▶ Play · ☆ Favourite (US-39); with a resume point
 * (US-40) ▶ Resume from 42:10 · ☆ Favourite · ↺ Start over · ⋯ More, so Favourite stays Right · OK
 * from the first action (05 §5.9). Where the route says the film won't play here, the first action
 * reads ▶ Try here anyway (US-28), from the resume point when there is one. Where the route puts
 * another app first and the device offers it, that app's action leads instead and Try here anyway
 * follows ☆ Favourite (05 §4.8 "Container won't play here", per device): Copy stream link on the
 * desktop (US-45a), Open in another app on an Android phone or tablet (US-45d); US-45c's "Open in
 * VLC" on the iPhone. On the phone the first action spans the
 * page and the others take the line under it, ⋯ More going up to ‹ Back's line (05 §4.8 phone).
 */
function Actions(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly point: ResumePoint | null;
  readonly playable: Playable | null;
  readonly compact: boolean;
}) {
  const { t } = useTranslator();
  const { model, item, point, playable, compact } = props;
  const label = useFirstLabel(point, playable);
  const external = useExternal(model, item, playable);
  const kind = leadKind(playable);
  const app = opensApp(kind);
  const lead = kind === 'copy-link' ? external.copyLink : app ? external.openApp : undefined;
  const wide = cx(styles.action, compact && styles.actionWide);
  const play = (
    <Button
      id="play"
      label={label}
      icon="play"
      variant={lead === undefined ? 'primary' : 'secondary'}
      // Until the film is known (a page opened by its path): the label stays, presses wait.
      loading={item === null}
      onPress={() => void model.play()}
      class={lead === undefined ? wide : undefined}
    />
  );
  return (
    <FocusZone
      id="actions"
      layout="row"
      order={1}
      defaultChild={lead === undefined ? 'play' : 'external'}
      class={cx(styles.actions, compact && styles.actionsCompact)}
    >
      {lead === undefined ? (
        play
      ) : (
        <Button
          id="external"
          label={t(app ? 'link.app' : 'link.copy')}
          icon={app ? 'external-app' : 'copy'}
          variant="primary"
          haspopup="dialog"
          onPress={lead}
          class={wide}
        />
      )}
      <FavouriteButton favourite={model.favourite} />
      {lead !== undefined && play}
      {point !== null && (
        <Button
          id="startover"
          label={t('movie.startover')}
          icon="refresh"
          loading={item === null}
          onPress={() => void model.startOver()}
        />
      )}
      {!props.compact && <FilmMore model={model} item={item} ghost={false} />}
    </FocusZone>
  );
}

/**
 * Under the action row (05 §4.8): the bar and "42 min of 1 h 52 min", for a film in progress whose
 * duration is known (the button says where it resumes either way).
 */
function ProgressLine({ point }: { readonly point: ResumePoint | null }) {
  const { t, format } = useTranslator();
  if (point === null || point.durationSec === undefined) return null;
  return (
    <p class={styles.progress}>
      <Thread at={point.atSec / point.durationSec} size="player" class={styles.progressBar} />
      <span class={styles.progressWords}>
        {t(
          'movie.progress',
          format.duration(point.atSec * 1000),
          format.duration(point.durationSec * 1000),
        )}
      </span>
    </p>
  );
}

/**
 * Whether `element`'s text is cut by its line clamp: measured after each render of a new `layout`
 * (the text, the mode, the layout family) and again on a resize (TV scales with the width).
 */
function useCut(element: { readonly current: HTMLElement | null }, layout: string): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const measure = (): void => {
      const el = element.current;
      setCut(el !== null && el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [element, layout]);
  return cut;
}

/** More's dialog: the whole plot, Close (Back closes it too), the focus back on More. */
function openPlot(
  overlays: ReturnType<typeof useApp>['overlays'],
  words: {
    readonly title: string;
    readonly plot: string;
    readonly close: string;
    readonly titleId: string;
  },
): void {
  overlays.openDialog({
    labelledBy: words.titleId,
    render: (close) => (
      <Dialog
        id="plot-dialog"
        titleId={words.titleId}
        title={words.title}
        actions={[{ id: 'close', label: words.close, onPress: close }]}
      >
        <p class={styles.dialogPlot} dir="auto">
          {words.plot}
        </p>
      </Dialog>
    ),
  });
}

/** The plot, cut after its lines with More (05 §4.8), and the credits under it. */
function Story(props: {
  readonly title: string;
  readonly credits: Credits;
  readonly mode: UiMode;
  readonly compact: boolean;
}) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { scoped } = useFocusEngine();
  const { plot } = props.credits;
  const ref = useRef<HTMLParagraphElement>(null);
  const cut = useCut(ref, `${props.mode} ${String(props.compact)} ${plot ?? ''}`);
  return (
    <>
      {plot !== undefined && (
        <div class={styles.plotArea}>
          <p ref={ref} class={styles.plot} dir="auto">
            {plot}
          </p>
          {cut && (
            <FocusZone id="story" layout="row" order={2} class={styles.moreRow}>
              <Button
                id="more"
                label={t('movie.more')}
                variant="ghost"
                haspopup="dialog"
                onPress={() =>
                  openPlot(overlays, {
                    title: props.title,
                    plot,
                    close: t('movie.close'),
                    titleId: scoped('plot-title'),
                  })
                }
              />
            </FocusZone>
          )}
        </div>
      )}
      <CreditList credits={props.credits} />
    </>
  );
}

/** Director and cast (05 §4.8): a label and the provider's words, each only when known. */
function CreditList({ credits }: { readonly credits: Credits }) {
  const { t } = useTranslator();
  const rows: VNode[] = [];
  if (credits.director !== undefined) {
    rows.push(
      <div key="director" class={styles.credit}>
        <dt class={styles.creditLabel}>{t('movie.director')}</dt>
        <dd class={styles.creditValue}>
          <bdi dir="auto">{credits.director}</bdi>
        </dd>
      </div>,
    );
  }
  if (credits.cast !== undefined) {
    rows.push(
      <div key="cast" class={styles.credit}>
        <dt class={styles.creditLabel}>{t('movie.cast')}</dt>
        <dd class={cx(styles.creditValue, styles.cast)}>
          <bdi dir="auto">{credits.cast}</bdi>
        </dd>
      </div>,
    );
  }
  return rows.length === 0 ? null : <dl class={styles.credits}>{rows}</dl>;
}

/** The plot area while the details load: 4 lines of skeleton, then "Loading the details…" (05 §4.15.1). */
function StorySkeleton() {
  const { t } = useTranslator();
  return (
    <div class={styles.plotArea}>
      <div class={styles.plotSkeleton}>
        <Skeleton shape="text" class={styles.plotLine} />
        <Skeleton shape="text" class={styles.plotLine} />
        <Skeleton shape="text" class={styles.plotLine} />
        <Skeleton shape="text" short class={styles.plotLine} />
      </div>
      <div class={styles.loading}>
        <LoadingLine text={t('movie.loading')} />
      </div>
    </div>
  );
}

/**
 * The details didn't load: a panel in place of the plot, the rest of the page usable (05 §4.14.1),
 * in the error table's words (US-51a).
 */
function StoryFailed(props: {
  readonly model: MovieDetailModel;
  readonly state: Extract<DetailState, { s: 'failed' }>;
  readonly page: boolean;
}) {
  const { t } = useTranslator();
  const { model } = props;
  return (
    <FocusZone id="extra" layout="column" order={2} class={styles.panel}>
      <AppErrorPanel
        id="panel"
        error={props.state.error}
        title={t(props.page ? 'movie.failed.page' : 'movie.failed')}
        on={{ retry: () => model.retry(), back: () => model.back() }}
      />
    </FocusZone>
  );
}

/**
 * US-27 AC4: the provider's raw name in tertiary text, when it differs from the clean title. On the
 * series page too (US-29b).
 */
export function RawName({
  item,
  class: className,
}: {
  readonly item: ItemSummary | null;
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const raw = rawNameOf(item);
  if (raw === undefined) return null;
  return (
    <p class={cx(styles.raw, className)}>
      <span class={styles.rawLabel}>{t('movie.raw.name')}</span>
      <bdi dir="auto">{raw}</bdi>
    </p>
  );
}

/** The title (05 §4.8: the clean title), or its skeleton while nothing is known. */
function Title({ item }: { readonly item: ItemSummary | null }) {
  if (item === null) {
    return (
      <div class={styles.titleSkeleton}>
        <Skeleton shape="text" short class={styles.titleBar} />
      </div>
    );
  }
  return (
    <h1 class={styles.title} dir="auto">
      {item.title}
    </h1>
  );
}

/** Where the focus goes when the page itself is a panel: the panel, unless a key moved it on. */
function usePanelFocus(shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  useLayoutEffect(() => {
    if (!shown) return;
    const at = engine.focused.get();
    if (at === null || at.id.startsWith(`${scope}/`)) engine.focus(scoped('extra'));
  }, [engine, scope, scoped, shown]);
}

/** The page with nothing to show (05 §4.14): it didn't load, or the provider has no such film. */
function PagePanel(props: {
  readonly model: MovieDetailModel;
  readonly mode: UiMode;
  readonly state: Extract<DetailState, { s: 'failed' | 'ready' }>;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  usePanelFocus(true);
  return (
    <div class={styles.page}>
      <FocusZone id="page" layout="column" defaultChild="extra" class={styles.content}>
        <TopLine model={model} />
        <div class={styles.pagePanel}>
          {state.s === 'failed' ? (
            <StoryFailed model={model} state={state} page />
          ) : (
            <FocusZone id="extra" layout="column" order={2}>
              <ErrorPanel
                id="panel"
                icon="info"
                title={t('movie.removed')}
                sentence={t('movie.removed.sentence')}
                actions={[{ id: 'back', label: t('movie.back'), onPress: () => model.back() }]}
              />
            </FocusZone>
          )}
        </div>
      </FocusZone>
    </div>
  );
}

/** The words, the actions and the story, in both layouts. */
function Info(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly mode: UiMode;
  readonly compact: boolean;
}) {
  const { model, item, state, mode, compact } = props;
  const credits = creditsOf(detailOf(state));
  const point = useStore(model.resume);
  const playable = useStore(model.playable);
  const chips = useStore(model.chips);
  const notice = useStore(model.subtitleNotice);
  return (
    <div class={styles.info}>
      <Title item={item} />
      <MetaLine item={item} state={state} />
      <TagLine item={item} state={state} chips={chips} playable={playable} />
      <Actions model={model} item={item} point={point} playable={playable} compact={compact} />
      <ProgressLine point={point} />
      {notice && (
        <div class={styles.notice}>
          <SubtitleNotice />
        </div>
      )}
      {state.s === 'loading' && <StorySkeleton />}
      {state.s === 'failed' && <StoryFailed model={model} state={state} page={false} />}
      {state.s === 'ready' && (
        <Story title={item?.title ?? ''} credits={credits} mode={mode} compact={compact} />
      )}
      <RawName item={item} />
    </div>
  );
}

function MovieDetailView({ model }: ScreenProps<MovieDetailModel>) {
  // A switch (US-15) or a resize renders the other layout on the same model.
  const mode = useUiMode();
  const wideFits = useWideFits();
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const compact = mode !== 'tv' && !wideFits;
  if (item === null && state.s !== 'loading') {
    return <PagePanel model={model} mode={mode} state={state} />;
  }
  const backdrop = detailOf(state)?.backdrop;
  return (
    <div class={styles.page}>
      {!compact && item !== null && backdrop !== undefined && (
        <Backdrop name={item.title} src={backdrop} />
      )}
      <FocusZone id="page" layout="column" defaultChild="actions" class={styles.content}>
        <TopLine model={model} end={compact && <FilmMore model={model} item={item} ghost />} />
        {compact ? (
          <>
            <Hero item={item} {...(backdrop === undefined ? {} : { backdrop })} />
            <Info model={model} item={item} state={state} mode={mode} compact />
          </>
        ) : (
          <div class={styles.columns}>
            <Poster item={item} class={styles.posterColumn} />
            <Info model={model} item={item} state={state} mode={mode} compact={false} />
          </div>
        )}
      </FocusZone>
    </div>
  );
}

/** S12 for one feature instance. */
export function movieDetailScreen(deps: MovieDetailDeps, handoff: Handoff): ScreenModule {
  return accountScreen({
    inUse: deps.session.active,
    createModel: (ctx, params, active) =>
      createMovieDetailModel(ctx, { ...deps, session: { active } }, handoff, params),
    View: MovieDetailView,
  });
}
