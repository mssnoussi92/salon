// Settings → Playback → Audio and subtitles (US-44a; PRD US-44 AC8; 05 §4.12.2, §5.4, §5.8, §7.6):
// a lazy screen at `/settings/audio`, opened from Settings' row. Top to bottom: the intro, "Sound,
// in order of preference" (three OrderRows), the switch "Subtitles for other languages" with its
// hint, "Subtitles, in order of preference" (three OrderRows), and the closing line.
// - Keys (TV, desktop): one vertical list of the seven rows (05 §4.12.2 "index-based"); Right from
//   a row focuses its Move up, Right again Move down, Left goes back; OK moves the row by one place
//   and the focus stays on the same button of the moved row, so OK again keeps moving it.
// - Mouse and touch: the buttons (icon and word on TV and the desktop, the icon with its name on
//   the phone, 44 pt). No drag, so nothing depends on a gesture (05 P1).
// The rows are keyed by place, so the focus order is always the order on screen; after a move the
// focus goes to the moved row's new place. Each move is announced ("Français, 2 of 3"). The page
// is taller than a TV screen: it moves with the focus (page-scroll.ts), the closing line included.
import type { TrackLang } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { OrderRow, SettingsRow } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { OWN_NAME } from './names.ts';
import {
  createTrackSettingsModel,
  type OrderKind,
  type Said,
  type TrackSettingsModel,
} from './page-model.ts';
import { measurePage, shiftFor, type PagePlaces } from './page-scroll.ts';
import styles from './tracks.module.css';

const HEADING = {
  audio: 'tracks.settings.audio',
  subtitles: 'tracks.settings.subtitles',
} as const;

/** The focus ID of a list's row at `place` (from 0): `audio.0`, its buttons `audio.0.up`, … */
const rowId = (list: OrderKind, place: number): string => `${list}.${String(place)}`;

/** One order: its heading, then a row per language, at its place. */
function OrderList(props: {
  readonly model: TrackSettingsModel;
  readonly list: OrderKind;
  readonly order: readonly TrackLang[];
  readonly class?: string;
}) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { model, list, order } = props;
  const headingId = scoped(`${list}-heading`);
  return (
    <>
      <h2 id={headingId} class={props.class ?? styles.heading}>
        {t(HEADING[list])}
      </h2>
      <div role="list" aria-labelledby={headingId}>
        {order.map((lang, place) => (
          <div key={place} role="listitem" class={styles.orderSlot}>
            <OrderRow
              id={rowId(list, place)}
              position={place + 1}
              label={t(OWN_NAME[lang])}
              lang={lang}
              first={place === 0}
              last={place === order.length - 1}
              onMove={(by) => {
                const now = model.move(list, lang, by);
                // The same button of the moved row keeps the focus (05 §4.12.2).
                engine.focus(scoped(`${rowId(list, now)}.${by < 0 ? 'up' : 'down'}`));
              }}
            />
          </div>
        ))}
      </div>
    </>
  );
}

/** The words a screen reader hears after a change (a polite live region, 05 §7.3). */
function useSaid(said: Said | null, autoLabel: string): string {
  const { t, format } = useTranslator();
  if (said === null) return '';
  if (said.s === 'switch') {
    return said.on ? t('tracks.settings.on', autoLabel) : t('tracks.settings.off', autoLabel);
  }
  return t(
    'tracks.settings.place',
    t(OWN_NAME[said.lang]),
    format.number(said.place),
    format.number(said.of),
  );
}

/**
 * The page's `reveal` (05 §5.3 rule 4): on TV one transform on the page, on the desktop the
 * window's scroll for a key move; a pointer or a finger already shows what it touches. The places
 * are measured after each render and on a resize, so `reveal` reads no layout.
 */
function usePageReveal(mode: UiMode) {
  const page = useRef<HTMLDivElement>(null);
  const places = useRef<PagePlaces | null>(null);
  const shift = useRef(0);
  const write = (y: number): void => {
    shift.current = y;
    const element = page.current;
    if (element !== null) element.style.transform = y === 0 ? '' : `translateY(${String(-y)}px)`;
  };
  useLayoutEffect(() => {
    const element = page.current;
    if (element === null) return;
    const known = measurePage(element, window.innerHeight);
    places.current = known;
    // A shorter page (the hint under the switch went away) never stays scrolled past its end.
    if (mode === 'tv') write(Math.max(0, Math.min(shift.current, known.end - known.view)));
  });
  useEffect(() => {
    const resized = (): void => {
      if (page.current !== null) places.current = measurePage(page.current, window.innerHeight);
    };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    const known = places.current;
    if (known === null || source === 'pointer' || mode === 'touch') return;
    if (mode === 'tv') write(shiftFor(known, at.id, shift.current));
    else if (source === 'keys') window.scrollTo(0, shiftFor(known, at.id, window.pageYOffset));
  };
  return { page, reveal };
}

function TrackSettingsView({ model }: ScreenProps<TrackSettingsModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const prefs = useStore(model.prefs);
  const said = useStore(model.said);
  const autoLabel = t('tracks.settings.auto');
  const announced = useSaid(said, autoLabel);
  const { page, reveal } = usePageReveal(mode);
  return (
    <div class={styles.page} ref={page}>
      <FocusZone id="page" layout="column" defaultChild={rowId('audio', 0)} reveal={reveal}>
        <div class={styles.content}>
          <div class={styles.top}>
            {/* ‹ Back where there's a pointer or a finger (05 P4, §5.6); TV has its Back key. */}
            {mode !== 'tv' && (
              <div class={styles.backSlot}>
                <Button
                  id="back"
                  label={t('tracks.settings.back')}
                  icon="back"
                  variant="ghost"
                  onPress={() => model.back()}
                />
              </div>
            )}
            <h1 class={styles.title}>{t('tracks.settings.title')}</h1>
          </div>
          <p class={styles.intro}>{t('tracks.settings.intro')}</p>
          <OrderList model={model} list="audio" order={prefs.audio} />
          <div class={styles.switchSlot}>
            <SettingsRow
              id="auto"
              label={autoLabel}
              on={prefs.autoSubtitles}
              onSelect={() => model.setAuto(!prefs.autoSubtitles)}
            />
            <p class={styles.hint}>{t('tracks.settings.auto.hint')}</p>
          </div>
          <OrderList
            model={model}
            list="subtitles"
            order={prefs.subtitles}
            class={cx(styles.heading, styles.after)}
          />
          {!prefs.autoSubtitles && <p class={styles.hint}>{t('tracks.settings.manual.hint')}</p>}
          <p class={styles.footer}>{t('tracks.settings.footer')}</p>
          <p class={UTILITY_CLASSES.visuallyHidden} role="status" aria-live="polite">
            {announced}
          </p>
        </div>
      </FocusZone>
    </div>
  );
}

/** The page (a lazy chunk): `SettingsPages.tracks` loads it behind Settings' row. */
export const trackSettingsScreen: ScreenModule = defineScreen({
  createModel: (ctx) => createTrackSettingsModel(ctx),
  View: TrackSettingsView,
});
