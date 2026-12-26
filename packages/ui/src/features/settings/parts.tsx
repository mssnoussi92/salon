// What the Settings screens share (UI-08; 05 §4.12): the page's top line with ‹ Back, the About
// content (S19; US-54 AC1) with its Open-source licences row, the rows of each section (Data and
// privacy's in data-rows.tsx, US-53, and backup-rows.tsx, US-41), and the dialogs and menus they
// open. Dumb: they read the model's stores and call its methods; dialogs and menus go through the
// shell's overlay layer (`useApp().overlays`), with the kit's OptionsMenu inside.
import type { ReadableStore, UiMode } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { OptionsMenu, type MenuOption } from '../../components/choice.tsx';
import { Notice } from '../../components/feedback.tsx';
import { SettingsRow } from '../../components/rows.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { StatusBadge } from '../../components/badges.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { LanguageChoice } from '../../i18n/locale.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import type { Overlays, UiModeChoice, UiModeState } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { salonName } from '../live/salon-words.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';
import {
  LANGUAGE_NAME,
  MODE_NAME,
  OTHER_SOURCES_CHOICES,
  type SettingsBaseModel,
  type SettingsModel,
} from './settings-model.ts';
import { exportFocusIds, ExportRow, ImportRow } from './backup-rows.tsx';
import { DataRow } from './data-rows.tsx';
import { FilmDatabaseCard } from './film-database-card.tsx';
import type { LanguagesSummary, SummarySwitch } from './languages-summary.ts';
import { choiceFocusId, OtherSourcesGroup } from './other-sources-row.tsx';
import styles from './settings.module.css';
import type { RowId, SectionId } from './types.ts';

export const SECTION_TITLE = {
  accounts: 'settings.section.accounts',
  playback: 'settings.section.playback',
  content: 'settings.section.content',
  display: 'settings.section.display',
  data: 'settings.section.data',
  diagnostics: 'settings.section.diagnostics',
  about: 'settings.section.about',
} as const satisfies Readonly<Record<SectionId, MessageKey>>;

/** The focus ID of a row: the same in both layouts, so a mode switch finds it again. */
export const rowFocusId = (row: RowId): string => `row.${row}`;

/**
 * What takes the focus in a row: the row itself, the choices of When a stream fails (US-66), whose
 * row is their zone, or Export library and its box (US-41).
 */
export function focusIdsOf(row: RowId): readonly string[] {
  const id = rowFocusId(row);
  if (row === 'other-sources') return OTHER_SOURCES_CHOICES.map((mode) => choiceFocusId(id, mode));
  return row === 'export' ? exportFocusIds(id) : [id];
}

/** About's own stops: Try again (the version), Open-source licences (US-54). */
export const ABOUT_RETRY = 'about.retry';
export const ABOUT_LICENCES = 'about.licences';
/** Film database (CMP-06): it does nothing on OK. */
export const ABOUT_FILMS = 'about.films';

/** The page's first line: ‹ Back where there's a pointer or a finger (05 P4, §5.6), the title. */
export function PageTop(props: {
  readonly model: Pick<SettingsBaseModel, 'back'>;
  readonly mode: UiMode;
  readonly title: string;
  readonly titleId?: string;
}) {
  const { t } = useTranslator();
  return (
    <div class={styles.top}>
      {props.mode !== 'tv' && (
        <div class={styles.backSlot}>
          <Button
            id="back"
            label={t('settings.back')}
            icon="back"
            variant="ghost"
            onPress={() => props.model.back()}
          />
        </div>
      )}
      <h1 id={props.titleId} class={styles.title}>
        {props.title}
      </h1>
    </div>
  );
}

/** A row's hint line, under it (05 §4.12 wireframes: "A PIN to protect this setting…"). */
function Hint({ text }: { readonly text: string }) {
  return <p class={styles.hint}>{text}</p>;
}

/**
 * An options menu (05 §8.2 Select / OptionsMenu) in the shell's overlay layer: centred over a
 * scrim on TV and desktop, a Sheet at the bottom on the phone (UI-06a); Back closes it, as the ✕
 * would, and the focus goes back to the row that opened it. Choosing closes it first, so the row
 * has the focus again when the choice applies.
 */
function openMenu(
  overlays: Overlays,
  mode: UiMode,
  menu: {
    readonly id: string;
    readonly title: string;
    readonly options: readonly MenuOption[];
    readonly chosen: string;
    readonly onChoose: (key: string) => void;
  },
): void {
  overlays.openDialog({
    labelledBy: `${menu.id}-title`,
    render: (close) => (
      <OptionsMenu
        id={menu.id}
        title={menu.title}
        options={menu.options}
        chosen={menu.chosen}
        onChoose={(key) => {
          close();
          menu.onChoose(key);
        }}
        {...(mode === 'touch' ? { sheet: { onClose: close } } : {})}
      />
    ),
  });
}

const LANGUAGE_CHOICES: readonly LanguageChoice[] = ['auto', 'en', 'fr'];

/** Display → Interface language (05 §4.12.3): Automatic (‹English›), English, Français. */
function LanguageRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const { i18n, overlays } = useApp();
  const mode = useUiMode();
  const choice = useStore(i18n.choice);
  const auto = t('settings.language.auto', t(LANGUAGE_NAME[i18n.deviceLocale]));
  const label = (key: LanguageChoice): string => (key === 'auto' ? auto : t(LANGUAGE_NAME[key]));
  const options = LANGUAGE_CHOICES.map((key): MenuOption =>
    key === 'auto' ? { key, label: auto } : { key, label: label(key), lang: key },
  );
  return (
    <>
      <SettingsRow
        id={rowFocusId('interface-language')}
        label={t('settings.language')}
        value={label(choice)}
        onSelect={() =>
          openMenu(overlays, mode, {
            id: 'settings-language',
            title: t('settings.language'),
            options,
            chosen: choice,
            onChoose: (key) => model.chooseLanguage(key as LanguageChoice),
          })
        }
      />
      <Hint text={t('settings.language.hint')} />
    </>
  );
}

const MODE_CHOICES: readonly UiModeChoice[] = ['auto', 'tv', 'touch', 'desktop'];

/**
 * Display → Interface mode (05 §4.12; US-15 AC2): Automatic (TV), TV, Touch, Desktop. While the
 * address's `?ui=` forces the mode for this tab, the row says that mode; a choice replaces it.
 */
function ModeRow(props: {
  readonly model: SettingsModel;
  readonly state: ReadableStore<UiModeState>;
}) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const state = useStore(props.state);
  const auto = t('settings.mode.auto', t(MODE_NAME[state.detected]));
  const label = (key: UiModeChoice): string => (key === 'auto' ? auto : t(MODE_NAME[key]));
  const current: UiModeChoice = state.source === 'url' ? state.mode : state.setting;
  return (
    <>
      <SettingsRow
        id={rowFocusId('interface-mode')}
        label={t('settings.mode')}
        value={label(current)}
        onSelect={() =>
          openMenu(overlays, state.mode, {
            id: 'settings-mode',
            title: t('settings.mode'),
            options: MODE_CHOICES.map((key) => ({ key, label: label(key) })),
            chosen: current,
            onChoose: (key) => props.model.chooseMode(key as UiModeChoice),
          })
        }
      />
      <Hint text={t('settings.mode.hint')} />
    </>
  );
}

/** Accounts → Manage accounts (05 §4.12: "Opens the Accounts manager (S07)", US-06). */
function AccountsRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  return (
    <>
      <SettingsRow
        id={rowFocusId('accounts')}
        label={t('settings.accounts')}
        onSelect={() => model.open('accounts')}
      />
      <Hint text={t('settings.accounts.hint')} />
    </>
  );
}

/**
 * Accounts → Live TV from every account (US-66 AC2, US-67; 05 §4.12.4): a switch, on by default,
 * that changes at once; its help line says what it does, or, with one account chosen, that it acts
 * when All accounts is shown.
 */
function LiveTogetherRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const on = useStore(model.liveTogether);
  const view = useStore(model.accountsView);
  return (
    <>
      <div class={styles.switchRow}>
        <SettingsRow
          id={rowFocusId('live-together')}
          label={t('settings.live')}
          on={on}
          onSelect={() => model.setLiveTogether(!on)}
        />
      </div>
      <Hint text={t(view === 'one' ? 'settings.live.hint.one' : 'settings.live.hint')} />
    </>
  );
}

/**
 * Content → Show adult categories (US-49 AC2; 05 §4.12): a switch, off by default, that changes at
 * once (no Save button) and says its state in words; under it, that a PIN comes later (OD-02 D-13).
 */
function AdultRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const on = useStore(model.showAdult);
  return (
    <>
      <div class={styles.switchRow}>
        <SettingsRow
          id={rowFocusId('adult')}
          label={t('settings.adult')}
          on={on}
          onSelect={() => model.setShowAdult(!on)}
        />
      </div>
      <Hint text={t('settings.adult.hint')} />
    </>
  );
}

/**
 * Content → Hidden from Salon's categories (US-72 AC12): how many there are; OK lists them by name, and
 * the one chosen is in its list again. It stays, without any left, for as long as Settings is open.
 */
function SalonHiddenRow({ model }: { readonly model: SettingsModel }) {
  const { t, format } = useTranslator();
  const { overlays } = useApp();
  const sheet = useUiMode() === 'touch';
  const hidden = useStore(model.salonHidden);
  const label = t('settings.salon.hidden');
  return (
    <>
      <SettingsRow
        id={rowFocusId('salon-hidden')}
        label={label}
        value={format.number(hidden.length)}
        disabled={hidden.length === 0}
        onSelect={() =>
          openActionMenu(overlays, {
            id: 'salon-hidden',
            title: label,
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
      <Hint text={t('settings.salon.hidden.hint')} />
    </>
  );
}

/** Whose list an entry is off: two kinds have an "Arabic · General". */
const KIND_NAME = {
  live: 'header.tab.live',
  movie: 'header.tab.movies',
  series: 'header.tab.series',
} as const;

/**
 * Playback → Autoplay next episode (US-35 AC2; 05 §4.12): a switch, on by default, that changes at
 * once; under it, when Salon asks first (AC3).
 */
function AutoplayRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const on = useStore(model.autoplay);
  return (
    <>
      <div class={styles.switchRow}>
        <SettingsRow
          id={rowFocusId('autoplay')}
          label={t('settings.autoplay')}
          on={on}
          onSelect={() => model.setAutoplay(!on)}
        />
      </div>
      <Hint text={t('settings.autoplay.hint')} />
    </>
  );
}

/** The switches' names: Français, العربية and English in their own words (US-63 AC2). */
const SWITCH_NAME = {
  fr: 'languages.switch.fr',
  ar: 'languages.switch.ar',
  en: 'languages.switch.en',
  sub: 'languages.switch.sub',
} as const satisfies Readonly<Record<SummarySwitch, MessageKey>>;

/**
 * The Content languages row's summary (05 §4.12): "Français, العربية, English, Subtitled · 214 of
 * 351 shown" on TV and desktop; "214 of 351 categories shown" on the phone (its frame), where the
 * names alone show until the counts are known. Each name is its own isolate, so العربية keeps its
 * comma and the next name where they belong (05 §7.6).
 */
function useSummaryWords(summary: LanguagesSummary | null, mode: UiMode): string | undefined {
  const { t, format } = useTranslator();
  if (summary === null) return undefined;
  const { on, counts } = summary;
  const names =
    on.length === 0
      ? t('settings.languages.none')
      : on.map((id) => isolate(t(SWITCH_NAME[id]))).join(', ');
  if (counts === null) return names;
  const shown = format.number(counts.shown);
  const total = format.number(counts.total);
  return mode === 'touch'
    ? t('settings.languages.count', shown, total)
    : t('settings.languages.summary', names, shown, total);
}

/**
 * Content → Content languages (US-63b; 05 §4.12, §4.12.1): opens S20's Settings variant; its
 * summary is the row's second line, and the hint shows only while there is none.
 */
function LanguagesRow({ model }: { readonly model: SettingsModel }) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const detail = useSummaryWords(useStore(model.languagesSummary), mode);
  return (
    <>
      <SettingsRow
        id={rowFocusId('languages')}
        label={t('settings.languages')}
        onSelect={() => model.open('languages')}
        {...(detail === undefined ? {} : { detail })}
      />
      {detail === undefined && <Hint text={t('settings.languages.hint')} />}
    </>
  );
}

const PAGE_ROW = {
  tracks: { label: 'settings.tracks', hint: 'settings.tracks.hint' },
  diagnostics: { label: 'settings.diagnostics', hint: 'settings.diagnostics.hint' },
} as const satisfies Readonly<Record<string, { label: MessageKey; hint: MessageKey }>>;

/** A row that opens another item's page, with its hint. */
function PageRowView(props: {
  readonly model: SettingsModel;
  readonly row: keyof typeof PAGE_ROW;
}) {
  const { t } = useTranslator();
  const { row } = props;
  return (
    <>
      <SettingsRow
        id={rowFocusId(row)}
        label={t(PAGE_ROW[row].label)}
        onSelect={() => props.model.open(row)}
      />
      <Hint text={t(PAGE_ROW[row].hint)} />
    </>
  );
}

/** One row of a section, as a pane (TV, desktop) or a group (touch) shows it. */
export function RowView({ model, row }: { readonly model: SettingsModel; readonly row: RowId }) {
  const { t } = useTranslator();
  switch (row) {
    case 'accounts':
      return <AccountsRow model={model} />;
    case 'live-together':
      return <LiveTogetherRow model={model} />;
    case 'autoplay':
      return <AutoplayRow model={model} />;
    case 'other-sources':
      return <OtherSourcesGroup model={model} id={rowFocusId(row)} />;
    case 'tracks':
    case 'diagnostics':
      return <PageRowView model={model} row={row} />;
    case 'languages':
      return <LanguagesRow model={model} />;
    case 'salon-hidden':
      return <SalonHiddenRow model={model} />;
    case 'adult':
      return <AdultRow model={model} />;
    case 'interface-language':
      return <LanguageRow model={model} />;
    case 'interface-mode':
      return <ModeRow model={model} state={model.uiMode} />;
    case 'export':
      return model.backup === null ? null : <ExportRow model={model.backup} id={rowFocusId(row)} />;
    case 'import':
      return model.backup === null ? null : <ImportRow model={model.backup} id={rowFocusId(row)} />;
    case 'clear-cache':
    case 'clear-progress':
    case 'remove-accounts':
    case 'reset-app':
      // Data and privacy (US-53): shown only when the root gives its actions (sections.ts).
      return model.data === null ? null : (
        <DataRow model={model.data} row={row} id={rowFocusId(row)} />
      );
    case 'about':
      // The phone's: About opens on its own screen (05 §4.12 phone wireframe).
      return (
        <SettingsRow
          id={rowFocusId('about')}
          label={t('settings.about.open')}
          onSelect={() => model.open('about')}
        />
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
 * About (S19; US-54 AC1): the name, what Salon is for (the household's own account), the version
 * and build date from `/version.json`, the build ID, the disclaimer (PRD L6), the privacy sentence,
 * then **Open-source licences ›** (the build's list, US-54) when the root gives it: About's first
 * row, so the focus starts there (05 §5.4); last, **Film database** when the home server has its key
 * (CMP-06). While the version loads, its values are text bars; if it can't be read, a notice says so
 * and **Try again** reads it again (05 P6).
 */
export function AboutContent({ model }: { readonly model: SettingsBaseModel }) {
  const { t, format } = useTranslator();
  const state = useStore(model.version);
  const films = useStore(model.films);
  useEffect(() => {
    model.loadVersion();
    model.loadFilms();
  }, [model]);
  const info = state.s === 'ready' ? state.info : null;
  return (
    <div class={styles.about}>
      <p class={styles.wordmark}>{t('shell.app.name')}</p>
      <p class={styles.lead}>{t('settings.about.lead')}</p>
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
