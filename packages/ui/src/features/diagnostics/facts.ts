// The facts at the top of Diagnostics (US-52 AC1; 05 §4.13 wireframe: "App · Interface · Content
// rules"), and the ones the round adds: the build ID, the device data's versions, the browser, the
// screen, the M8 counters and where the logs are kept. Pure: the screen and the report write the
// same lines from the same input.
import type { DiagnosticsSnapshot } from '@salon/core/app';
import type { NativeReportFacts } from '@salon/core/capabilities';
import type { DeviceInfo, EngineName, UiMode } from '@salon/core/ports';
import type { LanguageChoice, Locale } from '../../i18n/locale.ts';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import type { UiModeSource, UiModeState } from '../../shell/types.ts';
import type { FilmDatabaseKey } from '../settings/film-database.ts';
import type { VersionState } from '../settings/types.ts';
import type { Fact } from './types.ts';
import { ENGINE_NAME, codecName, joined } from './words.ts';

export interface FactsInput {
  readonly version: VersionState;
  readonly ui: UiModeState;
  readonly language: { readonly choice: LanguageChoice; readonly locale: Locale };
  /** The rules' and the device data's `dataVersion`s. */
  readonly rules: {
    readonly languages: number;
    readonly adult: number;
    readonly formats: number;
    readonly keys: number;
  };
  readonly profile: string;
  readonly device: Pick<DeviceInfo, 'userAgent' | 'screen' | 'engine'>;
  /** Absent: not known, or not yet. */
  readonly touch?: boolean;
  /** What the Android app says of the device (AND-06); absent in a browser. */
  readonly native?: NativeReportFacts;
  readonly viewport: { readonly w: number; readonly h: number };
  readonly snapshot: DiagnosticsSnapshot;
  /** Absent: the home server doesn't use a film database, or there is no companion. */
  readonly filmDatabase?: FilmDatabaseKey;
}

const FILM_DATABASE = {
  present: 'diagnostics.films.present',
  missing: 'diagnostics.films.missing',
  refused: 'diagnostics.films.refused',
} as const satisfies Readonly<Record<FilmDatabaseKey, MessageKey>>;

/** Settings' own words for the modes and the languages (05 §4.12, §7.6). */
const MODE_NAME = {
  tv: 'settings.mode.tv',
  touch: 'settings.mode.touch',
  desktop: 'settings.mode.desktop',
} as const satisfies Readonly<Record<UiMode, MessageKey>>;

const LANGUAGE_NAME = {
  en: 'settings.language.en',
  fr: 'settings.language.fr',
} as const satisfies Readonly<Record<Locale, MessageKey>>;

const BROWSER_NAME: Readonly<Record<EngineName, string>> = {
  chromium: 'Chromium',
  webkit: 'WebKit (Safari)',
  gecko: 'Gecko (Firefox)',
};

/** "Chromium 120": the browser's engine and its version, which the rules go by. */
export const browserName = ({ engine }: FactsInput['device']): string =>
  `${BROWSER_NAME[engine.name]} ${String(engine.major)}`;

/**
 * "TV (automatic)", "TV (from the address)", "TV (chosen in Settings)" (US-52 AC1). A switch, not
 * a record: minified, `url:"diagnostics.address"` reads as a host field to SEC-08's build scan.
 */
function sourceName(
  source: UiModeSource,
): 'diagnostics.auto' | 'diagnostics.address' | 'diagnostics.chosen' {
  switch (source) {
    case 'auto':
      return 'diagnostics.auto';
    case 'url':
      return 'diagnostics.address';
    case 'setting':
      return 'diagnostics.chosen';
  }
}

function appFact(version: VersionState, words: Translator): string | null {
  if (version.s === 'loading') return null;
  if (version.s === 'unavailable') return words.t('diagnostics.app.unknown');
  const { info } = version;
  const app = words.t(
    'diagnostics.app',
    info.version,
    words.format.dateWithYear(info.builtAt),
    words.format.time(info.builtAt),
  );
  return info.test ? joined([app, words.t('diagnostics.app.test')]) : app;
}

function playsFact(snapshot: DiagnosticsSnapshot, words: Translator): string {
  const { t, format } = words;
  const { m8, counters } = snapshot;
  const dropped = Object.values(counters.dropped).reduce((sum, n) => sum + (n ?? 0), 0);
  const parts: string[] = [];
  if (m8.plays > 0 && m8.rate !== undefined) {
    const rate = t('diagnostics.percent', format.number(Math.floor(m8.rate * 1000) / 10));
    parts.push(t('diagnostics.plays', format.number(m8.started), format.number(m8.plays), rate));
  }
  if (m8.excluded > 0) parts.push(t('diagnostics.plays.excluded', format.number(m8.excluded)));
  if (dropped > 0) parts.push(t('diagnostics.plays.dropped', format.number(dropped)));
  if (parts.length === 0) return t('diagnostics.plays.none');
  if (counters.since !== undefined) {
    parts.push(t('diagnostics.plays.since', format.dateWithYear(counters.since)));
  }
  return joined(parts);
}

function storageFact(snapshot: DiagnosticsSnapshot, words: Translator): string {
  const { state, dropped } = snapshot.storage;
  const { t, format } = words;
  const where =
    state === 'open'
      ? t('diagnostics.storage.open')
      : state === 'closed'
        ? t('diagnostics.storage.closed')
        : t('diagnostics.storage.memory');
  return dropped > 0
    ? joined([where, t('diagnostics.storage.dropped', format.number(dropped))])
    : where;
}

/** The engine of the last play (US-43 AC4), of this session or an earlier one. */
function playerFact(snapshot: DiagnosticsSnapshot, words: Translator): string {
  const last = [...snapshot.perf].reverse().find((event) => event.engine !== undefined);
  return last?.engine === undefined ? words.t('diagnostics.player.none') : ENGINE_NAME[last.engine];
}

/** The device in the Android app's words (AND-06): what the formats under them go by. */
function nativeFacts(native: NativeReportFacts, { t, format }: Translator): Fact[] {
  const { app, sdkInt, memory, decoders, outputs } = native;
  const listed = (names: readonly string[]): string =>
    names.length === 0 ? t('diagnostics.codecs.none') : joined(names);
  const gigabytes = format.number(Math.round((memory.totalMb / 1024) * 10) / 10);
  return [
    {
      id: 'android',
      label: t('diagnostics.fact.android'),
      value: joined([
        t('diagnostics.android', app.versionName, String(app.versionCode), String(sdkInt)),
        t('diagnostics.android.memory', gigabytes),
        ...(memory.lowRam ? [t('diagnostics.android.lowram')] : []),
      ]),
    },
    {
      id: 'pictures',
      label: t('diagnostics.fact.pictures'),
      value: listed(
        decoders.video.map(({ codec, maxHeight }) =>
          maxHeight === undefined
            ? codecName(codec)
            : t('diagnostics.codec.height', codecName(codec), String(maxHeight)),
        ),
      ),
    },
    {
      id: 'sound',
      label: t('diagnostics.fact.sound'),
      value: listed(decoders.audio.map(codecName)),
    },
    {
      id: 'sound-out',
      label: t('diagnostics.fact.sound.out'),
      value: listed(outputs.audio.map(codecName)),
    },
  ];
}

/** The facts, in the order the screen lists them. */
export function factsOf(input: FactsInput, words: Translator): Fact[] {
  const { t, format } = words;
  const { ui, language, rules, device, viewport, version } = input;
  const mode = t(sourceName(ui.source), t(MODE_NAME[ui.mode]));
  const name = t(LANGUAGE_NAME[language.locale]);
  const lang =
    language.choice === 'auto' ? t('diagnostics.auto', name) : t('diagnostics.chosen', name);
  const size = (w: number, h: number): string =>
    t('diagnostics.size', format.number(w), format.number(h));
  const n = (value: number): string => format.number(value);
  return [
    { id: 'app', label: t('diagnostics.fact.app'), value: appFact(version, words) },
    {
      id: 'build',
      label: t('diagnostics.fact.build'),
      value:
        version.s === 'ready'
          ? version.info.buildId
          : version.s === 'loading'
            ? null
            : t('diagnostics.none'),
      ltr: true,
    },
    {
      id: 'interface',
      label: t('diagnostics.fact.interface'),
      value: t('diagnostics.interface', mode, lang),
    },
    {
      id: 'rules',
      label: t('diagnostics.fact.rules'),
      value: t('diagnostics.rules', n(rules.languages), n(rules.adult)),
    },
    {
      id: 'device',
      label: t('diagnostics.fact.device'),
      value: t('diagnostics.device', input.profile, n(rules.formats), n(rules.keys)),
    },
    { id: 'engine', label: t('diagnostics.fact.engine'), value: browserName(device), ltr: true },
    { id: 'browser', label: t('diagnostics.fact.browser'), value: device.userAgent, ltr: true },
    {
      id: 'screen',
      label: t('diagnostics.fact.screen'),
      value: joined([
        t(
          'diagnostics.screen',
          size(device.screen.w, device.screen.h),
          size(viewport.w, viewport.h),
          format.number(device.screen.dpr),
        ),
        ...(input.touch === undefined
          ? []
          : [t(input.touch ? 'diagnostics.touch' : 'diagnostics.touch.none')]),
      ]),
    },
    ...(input.native === undefined ? [] : nativeFacts(input.native, words)),
    { id: 'player', label: t('diagnostics.fact.player'), value: playerFact(input.snapshot, words) },
    { id: 'plays', label: t('diagnostics.fact.plays'), value: playsFact(input.snapshot, words) },
    {
      id: 'storage',
      label: t('diagnostics.fact.storage'),
      value: storageFact(input.snapshot, words),
    },
    ...(input.filmDatabase === undefined
      ? []
      : [
          {
            id: 'films',
            label: t('diagnostics.fact.films'),
            value: t(FILM_DATABASE[input.filmDatabase]),
          },
        ]),
  ];
}
