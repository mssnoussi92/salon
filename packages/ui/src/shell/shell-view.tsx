// The shell's view (05 §8.2 AppShell): the header and the screen, then the dialogs, the toasts and
// the Staging badge above them. Dumb: it renders the navigation, header and overlay stores and
// reports what is mounted.
// The focus engine is provided under AppContext, and each navigation entry's screen renders in its
// own FocusScope (packages/focus/DESIGN.md §9; WSK-01).
import type { ReadableStore } from '@salon/core/ports';
import type { FocusEngine } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { cx } from '../components/control.ts';
import { ErrorPanel } from '../components/feedback.tsx';
import { holdsSheet } from '../components/overlays.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import { loadAround } from './around.ts';
import { AppContextProvider, useApp, useUiMode } from './context.ts';
import { desktopStage } from './desktop/entry.ts';
import { FocusProvider, FocusScope } from './focus/index.ts';
import { SCOPE_ATTRIBUTE } from './focus-keeper.ts';
import { BANNER_ORDER, BANNER_SCOPE, type HeaderModel } from './header/header-model.ts';
import { screenScope, type NavigationController } from './navigation.ts';
import type { DialogEntry, OverlayController } from './overlays.ts';
import styles from './shell.module.css';
import type { NoticeLine, StageControl } from './stage/types.ts';
import { touchStage, useHasTitleLine } from './touch/entry.ts';
import { tvFrame } from './tv/entry.ts';
import type { AppContext, ShellUpdates } from './types.ts';
import { useStore } from './use-store.ts';

export interface ShellViewProps {
  readonly context: AppContext;
  readonly engine: FocusEngine;
  readonly navigation: NavigationController;
  readonly overlays: OverlayController;
  readonly stage: StageControl;
  /** The header (UI-07), when the root gave one. */
  readonly header?: HeaderModel;
  /** The UpdateService (CORE-13): the line at the top of Home, Reload now on a failed screen. */
  readonly updates?: ShellUpdates;
}

export function ShellView(props: ShellViewProps) {
  const { context, engine, navigation, overlays, stage, header, updates } = props;
  const screen = <ScreenHost navigation={navigation} overlays={overlays} updates={updates} />;
  return (
    <AppContextProvider value={context}>
      <FocusProvider engine={engine}>
        {header === undefined ? (
          <div class={styles.shell}>
            {screen}
            <OverlayHost overlays={overlays} />
            {context.env.staging && <StagingBadge />}
          </div>
        ) : (
          <Frame
            header={header}
            stage={stage}
            navigation={navigation}
            staging={context.env.staging}
            updates={updates}
            covered={overlays.dialogOpen}
          >
            {screen}
            <OverlayHost overlays={overlays} />
          </Frame>
        )}
      </FocusProvider>
    </AppContextProvider>
  );
}

/** No UpdateService (a test's shell): never an offer. */
const NO_OFFER: ReadableStore<null> = { get: () => null, subscribe: () => () => undefined };

async function openUpdate(context: AppContext, updates: ShellUpdates): Promise<void> {
  try {
    const { openUpdateSheet } = await import('./update-sheet.tsx');
    openUpdateSheet(context, updates);
  } catch {
    // The chunk is the old build's: what the sheet offers first.
    updates.reload();
  }
}

/** Nothing of another mode's. */
const NOWHERE: ReadableStore<null> = { get: () => null, subscribe: () => () => undefined };

/**
 * The shell with what stands around a screen, by mode, each in a chunk of its own (around.ts). The TV
 * and the laptop (UI-13b): the wall with its top line, and the table, which is the screen itself
 * (tv/, desktop/). Touch (UI-13c): the title's line at the top, the table at the foot
 * (`--nav-block-end-size`) or, on a phone held sideways, at the inline start
 * (`--nav-inline-start-size`), the lamp's light behind the page. One element for every mode, its
 * children at fixed places, so a change of mode or of size keeps the screen (US-15 AC4).
 * The Staging badge hangs from the top edge, above every screen's first control, on touch down the side.
 * One line at the top of Home (05 §4.5 items 4 and 5): an account that ends, which the accounts feature
 * says with `useNoticeLine`, else "Update available" (CORE-13) when the UpdateService offers it (on Home
 * only). Its place is each frame's; on touch it is in the page's flow, under the title.
 */
function Frame(props: {
  readonly header: HeaderModel;
  readonly stage: StageControl;
  readonly navigation: NavigationController;
  readonly staging: boolean;
  readonly updates: ShellUpdates | undefined;
  readonly covered: ReadableStore<boolean>;
  readonly children: ComponentChildren;
}) {
  const { header, stage, navigation } = props;
  const word = navigation.touchLight;
  const section = useStore(header.section);
  const offer = useStore(props.updates?.banner ?? NO_OFFER);
  const covered = useStore(props.covered);
  const mode = useUiMode();
  const touch = mode === 'touch';
  const tv = mode === 'tv';
  // A screen waited for its mode's chunk; a device switched to another mode asks for it now.
  useEffect(() => {
    loadAround(mode).catch(() => undefined);
  }, [mode]);
  const around = useStore(touch ? touchStage : NOWHERE);
  const laptop = useStore(mode === 'desktop' ? desktopStage : NOWHERE);
  const television = useStore(tv ? tvFrame : NOWHERE);
  const { t } = useTranslator();
  const app = useApp();
  const said = useStore(stage.parts.notice);
  const hasLine = useHasTitleLine(header, stage);
  const shown = touch ? hasLine : section !== null;
  const { updates } = props;
  const update: NoticeLine | null =
    shown && offer !== null && updates !== undefined
      ? {
          icon: 'refresh',
          text: t('shell.update.line'),
          onOpen: () => void openUpdate(app, updates),
        }
      : null;
  const notice = said ?? update;
  return (
    <div
      class={cx(
        styles.shell,
        shown && touch && styles.withHeader,
        touch && notice !== null && styles.withNotice,
      )}
    >
      {around !== null && <around.LightLayer stage={stage} word={word} />}
      {television !== null && (
        <television.TvFrame model={header} stage={stage} navigation={navigation} notice={notice} />
      )}
      {laptop !== null && (
        <laptop.DesktopStage model={header} stage={stage} navigation={navigation} notice={notice} />
      )}
      {shown && around !== null && <around.TitleLine model={header} stage={stage} word={word} />}
      {notice !== null && around !== null && (
        <FocusScope scope={BANNER_SCOPE} order={BANNER_ORDER}>
          {/* Hidden from screen readers while a dialog covers it, as the screen is. */}
          <div class={styles.noticeHost} aria-hidden={covered ? true : undefined}>
            <around.TouchNotice line={notice} />
          </div>
        </FocusScope>
      )}
      {props.children}
      {around !== null && <around.TouchTable model={header} stage={stage} />}
      {props.staging && <StagingBadge />}
    </div>
  );
}

function ScreenHost({
  navigation,
  overlays,
  updates,
}: {
  readonly navigation: NavigationController;
  readonly overlays: OverlayController;
  readonly updates: ShellUpdates | undefined;
}) {
  const { t } = useTranslator();
  const state = useStore(navigation.screen);
  const covered = useStore(overlays.dialogOpen);
  const container = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (state.status !== 'loading' && container.current !== null) {
      navigation.screenShown(state.key, container.current);
    }
  }, [navigation, state]);
  const scope = screenScope(state.key);
  return (
    // tabIndex -1: the container holds the focus when its screen has nothing focusable (05 §5.3 rule 1).
    <main
      ref={container}
      class={styles.screen}
      tabIndex={-1}
      {...{ [SCOPE_ATTRIBUTE]: scope }}
      aria-busy={state.status === 'loading' ? true : undefined}
      aria-hidden={covered ? true : undefined}
    >
      {state.status !== 'loading' && (
        // Keyed by the entry: a new screen is a new scope, registered afresh.
        <FocusScope key={state.key} scope={scope}>
          {state.status === 'ready' ? (
            <state.View model={state.model} />
          ) : (
            // A panel in place (05 §4.14.1): a shape and words, never colour alone (A11Y-05). A
            // chunk that didn't load after a deploy offers the new build instead (CORE-13).
            <div class={styles.failed}>
              {state.updated && updates !== undefined ? (
                <ErrorPanel
                  id="failed"
                  icon="refresh"
                  title={t('shell.update.title')}
                  sentence={t('shell.update.sentence')}
                  actions={[
                    {
                      id: 'reload',
                      label: t('shell.update.reload'),
                      onPress: () => updates.reload(),
                    },
                  ]}
                />
              ) : (
                <ErrorPanel
                  id="failed"
                  title={t('shell.screen.failed')}
                  sentence={t('shell.screen.failed.sentence')}
                  actions={[
                    {
                      id: 'retry',
                      label: t('shell.screen.retry'),
                      onPress: () => navigation.retry(),
                    },
                  ]}
                />
              )}
            </div>
          )}
        </FocusScope>
      )}
    </main>
  );
}

function OverlayHost({ overlays }: { readonly overlays: OverlayController }) {
  const { dialogs, toasts } = useStore(overlays.state);
  return (
    <>
      {/* A box of their own, always there: a dialog that came and went among the shell's children made
          the browser restyle every element of the page (`> * + *` rules look at an element's siblings). */}
      <div>
        {dialogs.map((dialog, i) => (
          <DialogFrame
            key={dialog.key}
            dialog={dialog}
            top={i === dialogs.length - 1}
            overlays={overlays}
          />
        ))}
      </div>
      {/* Always in the document, so a new toast is announced (05 §7.3); toasts never take the focus. */}
      <div class={styles.toasts} role="status" aria-live="polite">
        {toasts.map((toast) => (
          <p key={toast.key} class={styles.toast}>
            {toast.text}
          </p>
        ))}
      </div>
    </>
  );
}

/** What the browser's own Tab stops on. */
const STOPS = 'a[href], button, input, select, textarea, [tabindex]';

/**
 * Tab goes round in the dialog (US-11 AC3): the browser alone would take it to the page underneath, which
 * only looks out of reach (`aria-modal`; `inert` needs Chromium 102).
 */
function keepTab(event: KeyboardEvent, frame: HTMLElement): void {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
  const stops = [...frame.querySelectorAll<HTMLElement>(STOPS)].filter(
    (each) => each.tabIndex >= 0 && !each.matches(':disabled') && each.getClientRects().length > 0,
  );
  // From what has the focus, a stop or not (the frame, a text to read with tabindex -1): a stop left on that
  // side is the browser's to find.
  const at = document.activeElement;
  const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const left = (each: Element): boolean =>
    each !== at && at !== null && (at.compareDocumentPosition(each) & side) !== 0;
  if (frame.contains(at) && stops.some(left)) return;
  const to = stops[event.shiftKey ? stops.length - 1 : 0];
  event.preventDefault();
  to?.focus();
}

/**
 * A dialog on its scrim. A press on the scrim itself never takes the DOM focus out of the trap
 * (05 §5.3 rule 1: one focus, always). A sheet, from the side, at the foot or beside its key, is a light
 * layer: a click or tap on the scrim outside it closes it as Back does (05 §5.2 row 2), the focus back on
 * the opener. A centred dialog asks for an answer and stays (05 §4.16).
 */
function DialogFrame({
  dialog,
  top,
  overlays,
}: {
  readonly dialog: DialogEntry;
  readonly top: boolean;
  readonly overlays: OverlayController;
}) {
  const frame = useRef<HTMLDivElement>(null);
  // Whether the press began on the scrim: a drag out of the frame ends there but isn't a click on it.
  const pressedScrim = useRef(false);
  useLayoutEffect(() => {
    if (frame.current !== null) overlays.dialogShown(dialog.key, frame.current);
  }, [overlays, dialog.key]);
  const onMouseDown = (event: MouseEvent): void => {
    pressedScrim.current = event.target === event.currentTarget;
    if (pressedScrim.current) event.preventDefault();
  };
  const onClick = (event: MouseEvent): void => {
    const onScrim = pressedScrim.current && event.target === event.currentTarget;
    pressedScrim.current = false;
    const light = frame.current !== null && holdsSheet(frame.current);
    if (onScrim && light && top) overlays.closeTopDialog();
  };
  return (
    // The scrim isn't a control: keys reach the dialog through the focus engine, and Back closes it.
    <div
      class={styles.scrim}
      aria-hidden={top ? undefined : true}
      onMouseDown={onMouseDown}
      onClick={onClick}
      onKeyDown={(event) => {
        if (top && frame.current !== null) keepTab(event, frame.current);
      }}
    >
      <div
        ref={frame}
        class={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialog.spec.labelledBy}
        tabIndex={-1}
      >
        {dialog.spec.render(dialog.close)}
      </div>
    </div>
  );
}

function StagingBadge() {
  const { t } = useTranslator();
  return (
    <div class={styles.badgeBar}>
      <p class={styles.stagingBadge}>{t('shell.staging')}</p>
    </div>
  );
}
