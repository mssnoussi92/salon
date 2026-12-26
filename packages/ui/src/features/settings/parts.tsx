// What the Settings screens share (UI-08, UI-19; 05 §4.12): the rows of each section (Data and privacy's in
// data-rows.tsx, US-53, and backup-rows.tsx, US-41) and the About content (S19; US-54 AC1). Dumb: they read
// the model's stores and call its methods; sheets and dialogs go through the shell's overlay layer
// (`useApp().overlays`).
import type { UiMode } from '@salon/core/ports';
import { useContext, useEffect } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { Notice } from '../../components/feedback.tsx';
import { SettingsRow } from '../../components/rows.tsx';
import { SideSheet } from '../../components/side-sheet.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { StatusBadge } from '../../components/badges.tsx';
import type { LanguageChoice } from '../../i18n/locale.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import type { UiModeChoice } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { salonName } from '../live/salon-words.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';
import {
  LANGUAGE_NAME,
  MODE_NAME,
  OTHER_SOURCES_CHOICES,
  OTHER_SOURCES_WORDS,
  START_CHOICES,
  START_NAME,
  type SettingsBaseModel,
  type SettingsModel,
} from './settings-model.ts';
import { ExportRow, ImportRow } from './backup-rows.tsx';
import { DataRow } from './data-rows.tsx';
import { FilmDatabaseCard } from './film-database-card.tsx';
import { Hint, OnWall } from './hint.tsx';
import { OtherSourcesGroup } from './other-sources-row.tsx';
import { useRowWords, type Words } from './row-words.ts';
import styles from './settings.module.css';
import type { RowId } from './types.ts';

/** The focus ID of a row: the same in every layout, so a mode switch finds it again. */
const rowFocusId = (row: RowId): string => `row.${row}`;

/** About's own stops: Try again (the version), Open-source licences (US-54). */
const ABOUT_RETRY = 'about.retry';
export const ABOUT_LICENCES = 'about.licences';
/** Film database (CMP-06): it does nothing on OK. */
const ABOUT_FILMS = 'about.films';

/** A state too long for the end of a phone's row stands under its name; on the panes it is at the end. */
function stateOf({ state }: Words, wall: boolean): { value?: string; detail?: string } {
  if (state === undefined) return {};
  return wall ? { value: state } : { detail: state };
}

interface Option<K extends string> {
  readonly key: K;
  readonly label: string;
  readonly lang?: string;
  /** What it does, under its name in the sheet. */
  readonly help?: string;
}

/** Up to this many values, OK on the TV takes the next one on the spot (05 §4.12, J12). */
const TURNS = 3;

/**
 * A setting with a few values (05 §4.12): on the TV OK takes the next one, from four on it opens a sheet;
 * on the laptop a popover beside the row, on touch a sheet; a tick on the one in use. Choosing closes the
 * sheet first, so that the row has the focus again when the choice applies.
 */
function ChoiceRow<K extends string>(props: {
  readonly id: string;
  readonly words: Words;
  readonly options: readonly Option<K>[];
  readonly chosen: K;
  readonly onChoose: (key: K) => void;
}) {
  const { id, words, options, chosen, onChoose } = props;
  const { overlays } = useApp();
  const turns = useUiMode() === 'tv' && options.length <= TURNS;
  const at = options.findIndex(({ key }) => key === chosen);
  const sheet = `${id}.options`;
  const titleId = `${sheet}-title`;
  return (
    <>
      <SettingsRow
        id={id}
        label={words.label}
        value={options[at]?.label ?? ''}
        acts={turns}
        onSelect={() => {
          if (turns) {
            const next = options[(at + 1) % options.length];
            if (next !== undefined) onChoose(next.key);
            return;
          }
          overlays.openDialog({
            labelledBy: titleId,
            render: (close) => (
              <SideSheet
                id={sheet}
                titleId={titleId}
                title={words.label}
                onClose={close}
                groups={[
                  {
                    id: 'options',
                    rows: options.map(({ key, label, lang, help }) => ({
                      id: key,
                      label,
                      ...(lang === undefined ? {} : { lang }),
                      ...(help === undefined ? {} : { line: help }),
                      chosen: key === chosen,
                      onPress: () => {
                        close();
                        onChoose(key);
                      },
                    })),
                  },
                ]}
              />
            ),
          });
        }}
      />
      <Hint text={words.hint} />
    </>
  );
}

interface RowProps {
  readonly model: SettingsModel;
  readonly words: Words;
}

/** Display → Interface language (05 §4.12.3): Automatic (‹English›), English, Français. */
function LanguageRow({ model, words }: RowProps) {
  const { t } = useTranslator();
  const { i18n } = useApp();
  return (
    <ChoiceRow<LanguageChoice>
      id={rowFocusId('interface-language')}
      words={words}
      options={[
        { key: 'auto', label: t('settings.language.auto', t(LANGUAGE_NAME[i18n.deviceLocale])) },
        { key: 'en', label: t(LANGUAGE_NAME.en), lang: 'en' },
        { key: 'fr', label: t(LANGUAGE_NAME.fr), lang: 'fr' },
      ]}
      chosen={useStore(i18n.choice)}
      onChoose={(key) => model.chooseLanguage(key)}
    />
  );
}

const MODES: readonly UiMode[] = ['tv', 'touch', 'desktop'];

/**
 * Display → Interface mode (05 §4.12; US-15 AC2): Automatic (TV), TV, Touch, Desktop. While the
 * address's `?ui=` forces the mode for this tab, the row says that mode; a choice replaces it.
 */
function ModeRow({ model, words }: RowProps) {
  const { t } = useTranslator();
  const state = useStore(model.uiMode);
  return (
    <ChoiceRow<UiModeChoice>
      id={rowFocusId('interface-mode')}
      words={words}
      options={[
        { key: 'auto', label: t('settings.mode.auto', t(MODE_NAME[state.detected])) },
        ...MODES.map((key) => ({ key, label: t(MODE_NAME[key]) })),
      ]}
      chosen={state.source === 'url' ? state.mode : state.setting}
      onChoose={(key) => model.chooseMode(key)}
    />
  );
}

/** Playback → When a stream fails (US-66; 05 §4.12.4): one row; on touch the three choices as a group. */
function OtherSourcesRow({ model, words }: RowProps) {
  const { t } = useTranslator();
  const id = rowFocusId('other-sources');
  const chosen = useStore(model.otherSources);
  if (useUiMode() === 'touch') return <OtherSourcesGroup model={model} id={id} />;
  return (
    <ChoiceRow
      id={id}
      words={words}
      options={OTHER_SOURCES_CHOICES.map((key) => ({
        key,
        label: t(OTHER_SOURCES_WORDS[key].name),
        help: t(OTHER_SOURCES_WORDS[key].help),
      }))}
      chosen={chosen}
      onChoose={(key) => model.chooseOtherSources(key)}
    />
  );
}

/** Playback → When Salon opens (PERS-05, J14): Home, or the last channel. */
function StartRow({ model, words }: RowProps) {
  const { t } = useTranslator();
  return (
    <ChoiceRow
      id={rowFocusId('start')}
      words={words}
      options={START_CHOICES.map((key) => ({ key, label: t(START_NAME[key]) }))}
      chosen={useStore(model.start)}
      onChoose={(key) => model.chooseStart(key)}
    />
  );
}

/** A switch: it changes at once, no Save button (05 §4.12). */
function SwitchRow(props: {
  readonly id: string;
  readonly words: Words;
  readonly on: boolean;
  readonly set: (on: boolean) => void;
}) {
  const { on, words } = props;
  return (
    <>
      <SettingsRow id={props.id} label={words.label} on={on} onSelect={() => props.set(!on)} />
      <Hint text={words.hint} />
    </>
  );
}

/**
 * Content → Hidden from Salon's categories (US-72 AC12): how many there are; OK lists them by name, and
 * the one chosen is in its list again. It stays, without any left, for as long as Settings is open.
 */
function SalonHiddenRow({ model, words }: RowProps) {
  const { t, format } = useTranslator();
  const { overlays } = useApp();
  const sheet = useUiMode() === 'touch';
  const hidden = useStore(model.salonHidden);
  return (
    <>
      <SettingsRow
        id={rowFocusId('salon-hidden')}
        label={words.label}
        value={format.number(hidden.length)}
        disabled={hidden.length === 0}
        onSelect={() =>
          openActionMenu(overlays, {
            id: 'salon-hidden',
            title: words.label,
            sheet,
            actions: hidden.map((category) => {
              const name = `${t(KIND_NAME[category.kind])} · ${salonName(category)(t, false)}`;
              return {
                key: category.id,
                label: name,
                icon: 'eye',
                onPress: () => model.showSalon(category, name),
              };
            }),
          })
        }
      />
      <Hint text={words.hint} />
    </>
  );
}

/** Whose list an entry is off: two kinds have an "Arabic · General". */
const KIND_NAME = {
  live: 'header.tab.live',
  movie: 'header.tab.movies',
  series: 'header.tab.series',
} as const;

/** One row of a section, in a pane or on the section's own page. */
export function RowView({ model, row }: { readonly model: SettingsModel; readonly row: RowId }) {
  const words = useRowWords(model, row);
  const wall = useContext(OnWall);
  const live = useStore(model.liveTogether);
  const autoplay = useStore(model.autoplay);
  const adult = useStore(model.showAdult);
  const id = rowFocusId(row);
  switch (row) {
    case 'live-together':
      return <SwitchRow id={id} words={words} on={live} set={(on) => model.setLiveTogether(on)} />;
    case 'start':
      return <StartRow model={model} words={words} />;
    case 'autoplay':
      return <SwitchRow id={id} words={words} on={autoplay} set={(on) => model.setAutoplay(on)} />;
    case 'salon-hidden':
      return <SalonHiddenRow model={model} words={words} />;
    case 'adult':
      return <SwitchRow id={id} words={words} on={adult} set={(on) => model.setShowAdult(on)} />;
    case 'other-sources':
      return <OtherSourcesRow model={model} words={words} />;
    case 'interface-language':
      return <LanguageRow model={model} words={words} />;
    case 'interface-mode':
      return <ModeRow model={model} words={words} />;
    case 'export':
      return model.backup === null ? null : (
        <ExportRow model={model.backup} id={id} words={words} />
      );
    case 'import':
      return model.backup === null ? null : (
        <ImportRow model={model.backup} id={id} words={words} />
      );
    case 'clear-cache':
    case 'clear-progress':
    case 'remove-accounts':
    case 'reset-app':
      // Data and privacy (US-53): shown only when the root gives its actions (sections.ts).
      return model.data === null ? null : (
        <DataRow model={model.data} row={row} id={id} words={words} state={stateOf(words, wall)} />
      );
    default:
      // The rows that open a page: the accounts, the tracks, the languages, Diagnostics, About.
      return (
        <>
          <SettingsRow
            id={id}
            label={words.label}
            onSelect={() => model.open(row)}
            {...stateOf(words, wall)}
          />
          <Hint text={words.hint} />
        </>
      );
  }
}

/** One fact of the About list: a label and its value, or a text bar while it loads. */
function Fact(props: {
  readonly label: string;
  readonly value: string | null;
  readonly ltr?: boolean;
}) {
  return (
    <div class={styles.fact}>
      <dt class={styles.factLabel}>{props.label}</dt>
      <dd class={styles.factValue}>
        {props.value === null ? (
          <span class={styles.factSkeleton}>
            <Skeleton shape="text" />
          </span>
        ) : (
          <span
            class={props.ltr === true ? UTILITY_CLASSES.tabularNums : undefined}
            dir={props.ltr === true ? 'ltr' : undefined}
          >
            {props.value}
          </span>
        )}
      </dd>
    </div>
  );
}

/**
 * About (S19; US-54 AC1): the name and what Salon is for, where the wall doesn't say them; the version
 * and build date from `/version.json`, the build ID, the disclaimer (PRD L6), the privacy sentence,
 * then **Open-source licences ›** (the build's list, US-54) when the root gives it: About's first
 * row, so the focus starts there (05 §5.4); last, **Film database** when the home server has its key
 * (CMP-06). While the version loads, its values are text bars; if it can't be read, a notice says so
 * and **Try again** reads it again (05 P6).
 */
export function AboutContent({ model }: { readonly model: SettingsBaseModel }) {
  const { t, format } = useTranslator();
  const wall = useContext(OnWall);
  const state = useStore(model.version);
  const films = useStore(model.films);
  useEffect(() => {
    model.loadVersion();
    model.loadFilms();
  }, [model]);
  const info = state.s === 'ready' ? state.info : null;
  return (
    <div class={styles.about}>
      {!wall && (
        <>
          <p class={styles.wordmark}>{t('shell.app.name')}</p>
          <p class={styles.lead}>{t('settings.about.lead')}</p>
        </>
      )}
      {state.s === 'unavailable' ? (
        <div class={styles.unavailable}>
          <Notice text={t('settings.about.unavailable')} />
          <div class={styles.retry}>
            <Button
              id={ABOUT_RETRY}
              icon="refresh"
              label={t('settings.about.retry')}
              loading={state.retrying}
              onPress={() => model.loadVersion()}
            />
          </div>
        </div>
      ) : (
        <dl class={styles.facts} aria-busy={info === null ? 'true' : undefined}>
          <Fact label={t('settings.about.version')} value={info?.version ?? null} />
          <Fact
            label={t('settings.about.built')}
            value={
              info === null
                ? null
                : t(
                    'settings.about.stamp',
                    format.dateWithYear(info.builtAt),
                    format.time(info.builtAt),
                  )
            }
          />
          <Fact label={t('settings.about.build')} value={info?.buildId ?? null} ltr />
        </dl>
      )}
      {info?.test === true && (
        <p class={styles.badgeLine}>
          <StatusBadge kind="warning" icon="warning" text={t('settings.about.test')} />
        </p>
      )}
      <p class={styles.paragraph}>{t('settings.about.disclaimer')}</p>
      <p class={styles.paragraph}>{t('settings.about.privacy')}</p>
      {model.licences && (
        <div class={styles.licencesRow}>
          <SettingsRow
            id={ABOUT_LICENCES}
            label={t('settings.licences')}
            onSelect={() => model.openLicences()}
          />
          <Hint text={t('settings.licences.hint')} />
        </div>
      )}
      {films && <FilmDatabaseCard id={ABOUT_FILMS} />}
    </div>
  );
}
