// What the film's page is made of on every device (UI-16; 05 §4.8): the wall's words, About, More's rows, the
// key that leads, the list one came from, and the page with nothing to show. The TV's page is ./tv-film.tsx,
// the phone's, the Fold's and the laptop's ./page-film.tsx.
import type { ItemSummary } from '@salon/core/domain';
import { derived, type ZapEntry } from '@salon/core/ports';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { ErrorPanel } from '../../components/feedback.tsx';
import type { SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { IconName } from '../../icons/index.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { WallSays } from '../../shell/stage/types.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { takenOff } from '../browse/raw-name.ts';
import type { FilmList } from '../browse/types.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { clockOf } from '../player/time.ts';
import { opensApp } from '../stream-link/kinds.ts';
import { openAbout, type AboutFacts } from './about.tsx';
import { leadKind, type ExternalActions } from './external.ts';
import { creditsOf, metaOf, rawNameOf, tagsOf } from './meta.ts';
import type { DetailState, MovieDetailModel } from './movie-detail-model.ts';
import { badgeProps, type Playable } from './playability.ts';
import type { ResumePoint } from './resume.ts';
import {
  genresOf,
  knownFacts,
  pictureOf,
  shortLength,
  WallChips,
  yieldingLine,
} from './wall-words.tsx';

export const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

/** What the wall says of this film, and what opens from its plot's line. */
export function useFilmWall(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly about: () => void;
  /** "ends at 22:06", the last of the facts: the laptop's, whose table doesn't say it. */
  readonly ends?: string | undefined;
}): WallSays {
  const { model, item, state } = props;
  const translator = useTranslator();
  const { t } = translator;
  const account = useAccountName();
  const chips = useStore(model.chips);
  const badge = badgeProps(t, useStore(model.playable));
  if (item === null) return { title: t('movie.loading'), size: 2 };
  const detail = detailOf(state);
  const { durationMs, genre } = metaOf(item, detail);
  const { year, rating } = knownFacts(item, translator);
  // One line has room for two genres, or for one and the account's name, which is never cut: the rating
  // gives way first, then the genre (US-69).
  const kind = genre === undefined ? undefined : isolate(genresOf(genre, account === null ? 2 : 1));
  const facts = yieldingLine(
    [year, durationMs === undefined ? undefined : shortLength(durationMs, translator)],
    [kind, rating],
    [account === null ? undefined : isolate(account), props.ends],
  );
  return {
    title: isolate(item.title),
    size: 1,
    ...(facts === '' ? {} : { facts }),
    ...(chips.length === 0 && badge === null
      ? {}
      : { chips: <WallChips chips={chips} badge={badge} /> }),
    plot: {
      text: creditsOf(detail).plot ?? t('movie.about'),
      lines: 3,
      onOpen: props.about,
      waiting: state.s === 'loading',
    },
    window: pictureOf(item, detail?.backdrop),
  };
}

/** "About this film", kept up to date while it is open. */
export function useAbout(model: MovieDetailModel): () => void {
  const { overlays } = useApp();
  const account = useAccountName();
  return () => {
    openAbout(
      overlays,
      derived([model.item, model.detail, model.chips], ([item, state, languages]): AboutFacts => {
        const detail = detailOf(state);
        return {
          title: item?.title ?? '',
          ...creditsOf(detail),
          genre: metaOf(null, detail).genre,
          languages,
          tags: tagsOf(item === null ? [] : takenOff(item).tags, detail),
          rawName: rawNameOf(item),
          account,
        };
      }),
    );
  };
}

/** A key that stands before Play (05 §4.8's table of situations). */
export interface Lead {
  readonly id: 'another' | 'external';
  readonly label: 'player.sources.version' | 'link.app' | 'link.copy';
  readonly icon: IconName;
  /** It opens a dialog first. */
  readonly haspopup?: 'dialog';
  readonly press: () => void;
}

/**
 * What leads the row, in Play's place: another version of a copy that is known not to play here (Ask me,
 * OD-26), else the other app, where the route puts it before Play. One alone, as the TV's row has no room
 * for both: the app is then in More.
 */
export function useLead(
  model: MovieDetailModel,
  playable: Playable | null,
  external: ExternalActions,
): Lead | undefined {
  const instead = useStore(model.instead);
  if (instead?.byItself === false) {
    return {
      id: 'another',
      label: 'player.sources.version',
      icon: 'play',
      press: () => void model.playAnother(),
    };
  }
  const kind = leadKind(playable);
  const app = opensApp(kind);
  const press = kind === 'copy-link' ? external.copyLink : app ? external.openApp : undefined;
  if (press === undefined) return undefined;
  return {
    id: 'external',
    ...(app ? { label: 'link.app', icon: 'external-app' } : { label: 'link.copy', icon: 'copy' }),
    haspopup: 'dialog',
    press,
  };
}

/**
 * The focus stays on the row's first key when another takes its place: what rules a copy out (its codecs,
 * the household's other versions) may come after the page. Without it, it falls to the key beside.
 */
export function useFirstKeyFocus(first: string): void {
  const { engine, scoped } = useFocusEngine();
  // Read before the row changes: afterwards the key that had it is gone.
  const at = engine.focused.get()?.id;
  const was = useRef(first);
  useLayoutEffect(() => {
    const had = at === scoped(was.current);
    if (was.current !== first && had) engine.focus(scoped(first));
    was.current = first;
  }, [first]);
}

/** A lead as a key of the row. */
export function LeadKey(props: { readonly lead: Lead; readonly variant?: 'primary' }) {
  const { t } = useTranslator();
  const { id, label, icon, haspopup, press } = props.lead;
  return (
    <Button
      id={id}
      label={t(label)}
      icon={icon}
      {...(haspopup === undefined ? {} : { haspopup })}
      {...(props.variant === undefined ? {} : { variant: props.variant })}
      onPress={press}
    />
  );
}

/** Play's words: on the key, and what a reader hears where it says more. */
export function usePlayWords(playable: Playable | null, point: ResumePoint | null) {
  const { t } = useTranslator();
  if (playable?.tryHere === true) return { label: t('movie.try') };
  if (point === null) return { label: t('movie.play') };
  return { label: t('movie.resume.short'), name: t('movie.resume', clockOf(point.atSec)) };
}

/** More's rows (05 §4.8): About, another app or the link where the device offers one, Remove. */
export function useMoreRows(props: {
  readonly model: MovieDetailModel;
  readonly external: ExternalActions;
  /** What leads the row isn't in More as well. */
  readonly lead: Lead | undefined;
  readonly point: ResumePoint | null;
  readonly about: () => void;
  /** The TV's row has no room for From the start once something stands before Play. */
  readonly fromStart?: boolean;
}): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const { model, external, lead, point } = props;
  const rows: SideSheetRow[] = [
    { id: 'about', label: t('movie.about'), icon: 'info', onPress: props.about },
  ];
  if (props.fromStart === true && point !== null) {
    rows.unshift({
      id: 'startover',
      label: t('movie.fromstart'),
      icon: 'refresh',
      onPress: () => void model.startOver(),
    });
  }
  if (external.openApp !== undefined && lead?.label !== 'link.app') {
    rows.push({ id: 'app', label: t('link.app'), icon: 'external-app', onPress: external.openApp });
  }
  if (external.copyLink !== undefined && lead?.label !== 'link.copy') {
    rows.push({ id: 'link', label: t('link.copy'), icon: 'copy', onPress: external.copyLink });
  }
  if (point !== null) {
    rows.push({
      id: 'remove',
      label: t('movie.continue.remove'),
      icon: 'close',
      onPress: () => void model.removeFromContinue(),
    });
  }
  return rows;
}

export const filmKey = (entry: ZapEntry): string => entry.itemKey;

/** The other films of the list one came from, entered on the one after this one. */
export interface Neighbours {
  readonly films: readonly ZapEntry[];
  readonly next: number;
}

export function neighboursOf(list: FilmList | null, id: string): Neighbours {
  if (list === null) return { films: [], next: 0 };
  const at = list.entries.findIndex(({ item }) => item.id === id);
  const films = list.entries.filter((_, index) => index !== at);
  return { films, next: Math.max(0, Math.min(at, films.length - 1)) };
}

/** Nothing to show (05 §4.14): the page didn't load, or the provider has no such film. */
export function Gone(props: {
  readonly model: MovieDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  useStage({ tableTop: 134, light: 'films' });
  return (
    <FocusZone id="extra" layout="column" class={props.class}>
      {state.s === 'failed' ? (
        <AppErrorPanel
          id="panel"
          error={state.error}
          title={t('movie.failed.page')}
          on={{ retry: () => model.retry(), back: () => model.back() }}
        />
      ) : (
        <ErrorPanel
          id="panel"
          icon="info"
          title={t('movie.removed')}
          sentence={t('movie.removed.sentence')}
          actions={[{ id: 'back', label: t('movie.back'), onPress: () => model.back() }]}
        />
      )}
    </FocusZone>
  );
}
