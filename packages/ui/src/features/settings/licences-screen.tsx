// About → Open-source licences (US-54 AC1, SET-05; 04 §8 "About → Licences"; 05 §4.12 About,
// §4.14, §4.15, §5.4, §5.8): a page at `/about/licences`, opened from About's row, in Settings'
// chunk. Top to bottom: ‹ Back (not on TV) and the title; what the list is; one card per package of
// this build, by name: its name and version, its licence (the SPDX id), its copyright lines; then
// when the list was made. The list is a file of the build (tools/licences.ts), read when the page
// opens: text bars while it loads (05 §4.15.1), a notice and **Try again** if it can't be read
// (05 §4.14, P6).
// - Keys (TV, desktop): the cards are one vertical list, the first focused (05 §5.4: the first
//   row); on TV the page moves with the focus by one transform (page-scroll.ts), with the keys on
//   the desktop the window scrolls. Back returns to About, on its row.
// - Mouse and touch: the window scrolls; nothing to tap but ‹ Back (05 §5.8: no gesture needed).
// A package's name, version, licence and copyright lines are the packages' own words: they stay as
// written in both interface languages.
import type { UiMode } from '@salon/core/ports';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, Notice } from '../../components/feedback.tsx';
import { RowSkeleton } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { usePageReveal } from '../tracks/page-scroll.ts';
import { createLicencesModel, type LicencesModel } from './licences-model.ts';
import { PageTop } from './parts.tsx';
import styles from './settings.module.css';
import type { LicenceEntry, LicencesState, SettingsShared } from './types.ts';

/** The focus ID of the card at `index` (from 0): the list is the build's, so it never reorders. */
const cardId = (index: number): string => `licence.${String(index)}`;
const RETRY = 'licences.retry';

/** Text bars in the cards' shape while the list loads; never focusable (05 §4.15.1). */
const SKELETONS = 3;

/**
 * One package: its name with its version at the line's end, its licence, its copyright lines.
 * Focusable, so the keys go through the list and the page follows them on TV (05 §5.3); it does
 * nothing on OK.
 */
function LicenceCard({ id, entry }: { readonly id: string; readonly entry: LicenceEntry }) {
  const { t } = useTranslator();
  const ref = useFocusItem(id);
  return (
    <li
      ref={ref}
      tabIndex={-1}
      class={cx(styles.licence, FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill)}
    >
      <p class={styles.licenceTop}>
        <span class={styles.licenceName}>{entry.name}</span>{' '}
        <span class={cx(styles.licenceMeta, UTILITY_CLASSES.tabularNums)}>
          {t('settings.licences.version', entry.version)}
        </span>
      </p>
      <p class={styles.licenceMeta}>{t('settings.licences.licence', entry.license)}</p>
      {entry.copyright.map((line) => (
        <p key={line} class={styles.licenceMeta}>
          {line}
        </p>
      ))}
    </li>
  );
}

/** The list, or what stands in for it while it loads, when it can't be read, or when it's empty. */
function LicencesBody(props: { readonly model: LicencesModel; readonly state: LicencesState }) {
  const { t } = useTranslator();
  const titleId = useFocusEngine().scoped('list-title');
  const { model, state } = props;
  if (state.s === 'loading') {
    return (
      <div class={styles.licences} aria-busy="true">
        {Array.from({ length: SKELETONS }, (_, index) => (
          <div key={index} class={styles.licenceSlot}>
            <RowSkeleton />
          </div>
        ))}
      </div>
    );
  }
  if (state.s === 'unavailable') {
    return (
      <div class={styles.unavailable}>
        <Notice text={t('settings.licences.unavailable')} />
        <div class={styles.retry}>
          <Button
            id={RETRY}
            icon="refresh"
            label={t('settings.about.retry')}
            loading={state.retrying}
            onPress={() => model.load()}
          />
        </div>
      </div>
    );
  }
  if (state.packages.length === 0) return <EmptyState text={t('settings.licences.empty')} />;
  return (
    <>
      <h2 id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
        {t('settings.licences.list')}
      </h2>
      <ul class={styles.licences} aria-labelledby={titleId}>
        {state.packages.map((entry, index) => (
          <LicenceCard key={`${entry.name}@${entry.version}`} id={cardId(index)} entry={entry} />
        ))}
      </ul>
      <p class={styles.paragraph}>{t('settings.licences.footer')}</p>
    </>
  );
}

/** Where the focus starts (05 §5.4): the first card, or Try again; on TV nothing until either. */
function firstFocus(state: LicencesState, mode: UiMode): string | undefined {
  if (state.s === 'unavailable') return RETRY;
  if (state.s === 'ready' && state.packages.length > 0) return cardId(0);
  return mode === 'tv' ? undefined : 'back';
}

/**
 * Once the list shows, the first card takes the focus (05 §5.4) from Try again, which goes, from
 * nowhere (TV, while it loaded), or from ‹ Back where the screen's entry put it while the list
 * loaded; a focus the user moved by a key or the pointer stays where they put it.
 */
function useFocusOnArrival(ready: boolean, moved: { readonly current: boolean }): void {
  const { engine, scoped } = useFocusEngine();
  const onRetry = useRef(false);
  // Read while rendering, before a change unmounts the button.
  if (!ready) onRetry.current = engine.focused.get()?.id === scoped(RETRY);
  useLayoutEffect(() => {
    if (!ready) return;
    if (onRetry.current || !moved.current || engine.focused.get() === null) {
      engine.focus(scoped(cardId(0)));
    }
    onRetry.current = false;
  }, [engine, scoped, ready, moved]);
}

function LicencesView({ model }: ScreenProps<LicencesModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const state = useStore(model.state);
  useEffect(() => model.load(), [model]);
  const { page, reveal } = usePageReveal(mode);
  const moved = useRef(false);
  const first = firstFocus(state, mode);
  useFocusOnArrival(first === cardId(0), moved);
  return (
    <div class={styles.page} ref={page}>
      <FocusZone
        id="page"
        layout="column"
        reveal={(at, source) => {
          if (source === 'keys' || source === 'pointer') moved.current = true;
          reveal(at, source);
        }}
        {...(first === undefined ? {} : { defaultChild: first })}
      >
        <PageTop model={model} mode={mode} title={t('settings.licences')} />
        <div class={styles.aboutPage}>
          <div class={styles.about}>
            <p class={styles.lead}>{t('settings.licences.intro')}</p>
            <LicencesBody model={model} state={state} />
          </div>
        </div>
      </FocusZone>
    </div>
  );
}

/** Open-source licences of one feature instance (US-54). */
export function licencesScreen(shared: SettingsShared): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createLicencesModel(ctx, shared),
    View: LicencesView,
  });
}
