// What the series' page is made of on every device (UI-16; 05 §4.9): what is left of an episode, the About
// sheets, More's rows, the seasons' names and their line, where the focus goes when a panel comes, and the
// page with nothing to show. The TV's page is ./tv-series.tsx, the phone's, the Fold's and the laptop's
// ./page-series.tsx.
import type { Episode } from '@salon/core/domain';
import { derived } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { minuteOf } from '../../components/ends-at.tsx';
import { ErrorPanel } from '../../components/feedback.tsx';
import type { SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { YieldingLine } from '../../shell/stage/types.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { progressFacts } from '../browse/markers.ts';
import { takenOff } from '../browse/raw-name.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { openAbout, type AboutFacts } from '../movie-detail/about.tsx';
import { rawNameOf, shownText, tagsOf } from '../movie-detail/meta.ts';
import { lineOf, yieldingLine } from '../movie-detail/wall-words.tsx';
import { episodeFacts } from './episodes.ts';
import type { DetailState, SeriesDetailModel } from './series-detail-model.ts';

export const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

export const LIST = 'episodes-';
/** One list a season, each with its own place (UI-04 §5). */
export const listIdOf = (season: number | null): string => `${LIST}${String(season ?? 'none')}`;
export const seasonIdOf = (season: number): string => `season-${String(season)}`;
export const episodeKey = (episode: Episode): string => episode.id;

/** What is left of an episode in ms: of a started one from its place, else all of it; undefined: unknown. */
export function leftOf(model: SeriesDetailModel, episode: Episode): number | undefined {
  const record = model.progressOf(episode);
  const key = model.badgeKey(episode);
  const started = key !== null && model.badges.get()?.get(key).progress === 'inProgress';
  const left = started && record !== undefined ? progressFacts(record).leftMs : undefined;
  return left ?? episodeFacts(episode).durationMs;
}

/** The two sheets of More: the series', and the episode's the remote is on. */
export function useAbout(model: SeriesDetailModel) {
  const { t, format } = useTranslator();
  const { overlays } = useApp();
  const account = useAccountName();
  return {
    series: () =>
      openAbout(
        overlays,
        derived(
          [model.item, model.detail, model.chips],
          ([item, state, languages]): AboutFacts => ({
            title: item?.title ?? '',
            plot: shownText(detailOf(state)?.plot),
            languages,
            tags: tagsOf(item === null ? [] : takenOff(item).tags, null),
            rawName: rawNameOf(item),
            account,
          }),
        ),
      ),
    episode: (episode: Episode) => {
      const { title, plot } = episodeFacts(episode);
      const name = t('show.episode.untitled', format.number(episode.number));
      openAbout(
        overlays,
        derived([model.item], (): AboutFacts => ({
          title: lineOf(name, title === undefined ? undefined : isolate(title)),
          plot,
        })),
      );
    },
  };
}

/** More's rows (05 §4.9): About the episode and the series, From the start, Remove. */
export function useMoreRows(props: {
  readonly model: SeriesDetailModel;
  /** The episode the page speaks of: the remote's, or the main key's. */
  readonly current: Episode | undefined;
  readonly about: ReturnType<typeof useAbout>;
}): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const { model, current, about } = props;
  const started = useStore(model.started);
  const key = current === undefined ? null : model.badgeKey(current);
  const rows: SideSheetRow[] = [];
  if (current !== undefined && episodeFacts(current).plot !== undefined) {
    rows.push({
      id: 'episode',
      label: t('show.about.episode'),
      icon: 'info',
      onPress: () => about.episode(current),
    });
  }
  rows.push({ id: 'about', label: t('show.about'), icon: 'series', onPress: about.series });
  if (current !== undefined && key !== null && started.includes(key)) {
    rows.push({
      id: 'startover',
      label: t('movie.fromstart'),
      icon: 'refresh',
      onPress: () => void model.startOver(current),
    });
  }
  if (started.length > 0) {
    rows.push({
      id: 'remove',
      label: t('movie.continue.remove'),
      icon: 'close',
      onPress: () => void model.removeFromContinue(),
    });
  }
  return rows;
}

/** "Episode 4, The Fourth Episode, ends at 21:32" (05 §4.9); no hour for an unknown length. */
export function useEpisodeLine(
  model: SeriesDetailModel,
  current: Episode | undefined,
): string | YieldingLine | undefined {
  const { t, format } = useTranslator();
  const now = useStore(minuteOf(useApp().clock));
  useStore(model.badges);
  if (current === undefined) return undefined;
  const { title } = episodeFacts(current);
  const left = leftOf(model, current);
  // The name shortens, never the hour.
  return yieldingLine(
    [t('show.episode.untitled', format.number(current.number))],
    [title === undefined ? undefined : isolate(title)],
    [left === undefined ? undefined : t('home.ends', format.time(now + left))],
  );
}

/** "Season 2", "Specials". */
export function useSeasonName(): (number: number) => string {
  const { t, format } = useTranslator();
  return (number) => (number === 0 ? t('show.specials') : t('show.season', format.number(number)));
}

/** Moving through the seasons by the keys shows their episodes at once: the data is there (05 §4.9). */
export function useSeasonFollow(model: SeriesDetailModel): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((at) => {
        const on = model.seasons.get().find(({ number }) => at?.id === scoped(seasonIdOf(number)));
        if (on !== undefined) model.selectSeason(on.number);
      }),
    [engine, scoped, model],
  );
}

/** Brings a season into view in its line, its ring whole. */
export function tabReveal(at: FocusTarget): void {
  const tab = document.querySelector(`[data-focus-id="${at.id}"]`);
  const line = tab?.parentElement;
  if (tab == null || line == null) return;
  const [to, box] = [tab.getBoundingClientRect(), line.getBoundingClientRect()];
  // The ring keeps its room.
  const room = to.height / 2;
  if (to.left - room < box.left) line.scrollLeft += to.left - room - box.left;
  else if (to.right + room > box.right) line.scrollLeft += to.right + room - box.right;
}

/**
 * The focus goes to a panel that takes the row's place, on the TV unless a key took it to the wall; and back to the row
 * when Try again takes the panel away, where it waits for the episodes.
 */
export function usePanelFocus(shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  const tv = useUiMode() === 'tv';
  const was = useRef(false);
  useLayoutEffect(() => {
    if (!shown) {
      if (was.current) engine.focus(scoped('lists'));
      was.current = false;
      return;
    }
    was.current = true;
    const at = engine.focused.get()?.id;
    // The laptop's first focus is on the wall, on a main key that goes with nothing to play.
    if (tv && at?.startsWith(`${scope}/wall/`) === true) return;
    engine.focus(scoped('extra'));
  }, [engine, scope, scoped, shown, tv]);
}

/** Nothing to show (05 §4.14): the page didn't load, or the provider has no such series. */
export function Gone(props: {
  readonly model: SeriesDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  useStage({ tableTop: 134, light: 'series' });
  usePanelFocus(true);
  return (
    <FocusZone id="extra" layout="column" class={props.class}>
      {state.s === 'failed' ? (
        <AppErrorPanel
          id="panel"
          error={state.error}
          title={t('show.failed.page')}
          on={{ retry: () => model.retry(), back: () => model.back() }}
        />
      ) : (
        <ErrorPanel
          id="panel"
          icon="info"
          title={t('show.removed')}
          sentence={t('show.removed.sentence')}
          actions={[{ id: 'removed-back', label: t('show.back'), onPress: () => model.back() }]}
        />
      )}
    </FocusZone>
  );
}
