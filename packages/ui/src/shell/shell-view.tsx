// The shell's view (05 §8.2 AppShell): the header and the screen, then the dialogs, the toasts and
// the Staging badge above them. Dumb: it renders the navigation, header and overlay stores and
// reports what is mounted. The header's space above the screen is CSS (shell.module.css).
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
import { AppContextProvider, useUiMode } from './context.ts';
import { FocusProvider, FocusScope } from './focus/index.ts';
import { SCOPE_ATTRIBUTE } from './focus-keeper.ts';
import { Header } from './header/header.tsx';
import type { HeaderModel } from './header/header-model.ts';
import { screenScope, type NavigationController } from './navigation.ts';
import type { DialogEntry, OverlayController } from './overlays.ts';
import styles from './shell.module.css';
import { PLAIN_STAGE } from './stage/stage-store.ts';
import type { StageControl } from './stage/types.ts';
import { loadTouchStage, touchStage, useHasTitleLine } from './touch/entry.ts';
import { useHeaderLayout, type HeaderLayout } from './touch-layout.ts';
import type { AppContext, HomeBanner, ShellUpdates } from './types.ts';
import { BannerHost, UpdateBanner } from './update-banner.tsx';
import { useStore } from './use-store.ts';

export interface ShellViewProps {
  readonly context: AppContext;
  readonly engine: FocusEngine;
  readonly navigation: NavigationController;
  readonly overlays: OverlayController;
  readonly stage: StageControl;
  /** The header (UI-07), when the root gave one. */
  readonly header?: HeaderModel;
  /** The UpdateService (CORE-13): the banner at the top of Home, Reload now on a failed screen. */
  readonly updates?: ShellUpdates;
  /** The accounts' banners at the top of Home (US-09, US-69), above "Update available". */
  readonly banner?: ReadableStore<HomeBanner | null>;
}

export function ShellView(props: ShellViewProps) {
  const { context, engine, navigation, overlays, stage, header, updates, banner } = props;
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
          <HeaderFrame
            header={header}
            stage={stage}
            navigation={navigation}
            staging={context.env.staging}
            updates={updates}
            banner={banner}
            covered={overlays.dialogOpen}
          >
            {screen}
            <OverlayHost overlays={overlays} />
          </HeaderFrame>
        )}
      </FocusProvider>
    </AppContextProvider>
  );
}

/** No UpdateService (a test's shell): never an offer. */
const NO_OFFER: ReadableStore<null> = { get: () => null, subscribe: () => () => undefined };

/** No account banner (Home hasn't opened yet, or a test's shell): nothing to say. */
const NO_BANNER: ReadableStore<null> = { get: () => null, subscribe: () => () => undefined };
const NOTHING: ReadableStore<number> = { get: () => 0, subscribe: () => () => undefined };

/** The room a header's layout takes when it isn't its mode's own (UI-06a). */
const LAYOUT_CLASS: Readonly<Partial<Record<HeaderLayout, string | undefined>>> = {
  tv: undefined,
  desktop: undefined,
  narrow: styles.narrow,
};

/** Nothing of touch in the other modes. */
const NOWHERE: ReadableStore<null> = { get: () => null, subscribe: () => () => undefined };

/**
 * The shell with what stands around a screen. TV and desktop: the header above a screen of its
 * section, the space it takes kept at the top (`--header-block-size`), and in TV mode the screen slid
 * up with it while it is collapsed. Touch (UI-13c): the title's line at the top, the table at the foot
 * (`--nav-block-end-size`) or, on a phone held sideways, at the inline start
 * (`--nav-inline-start-size`), the lamp's light behind the page. One frame for every mode, its
 * children at fixed places, so a change of mode or of size keeps the screen (US-15 AC4).
 * The Staging badge goes into the header while it shows (it would sit on the header's tabs); elsewhere
 * it hangs from the top edge, above every screen's first control, on touch down the side.
 * The banners at the top of Home sit between the header and the screen, in the page's flow, and
 * slide away with the header in TV mode: the accounts' (US-09; US-69: up to two under All accounts)
 * while they have something to say and Home is the top screen, then "Update available" (CORE-13)
 * when the UpdateService offers it (on Home only); most urgent first, two at most (05 §4.5).
 */
function HeaderFrame(props: {
  readonly header: HeaderModel;
  readonly stage: StageControl;
  readonly navigation: NavigationController;
  readonly staging: boolean;
  readonly updates: ShellUpdates | undefined;
  readonly banner: ReadableStore<HomeBanner | null> | undefined;
  readonly covered: ReadableStore<boolean>;
  readonly children: ComponentChildren;
}) {
  const { header, stage } = props;
  const word = props.navigation.touchLight;
  const section = useStore(header.section);
  const collapsed = useStore(header.collapsed);
  const offer = useStore(props.updates?.banner ?? NO_OFFER);
  const own = useStore(props.banner ?? NO_BANNER);
  const said = useStore(own?.count ?? NOTHING);
  const covered = useStore(props.covered);
  const frame = useRef<HTMLDivElement>(null);
  const mode = useUiMode();
  const layout = useHeaderLayout(mode, frame);
  const touch = mode === 'touch';
  // The TV's rebuilt screens stand on the stage (UI-21): the header is the wall's top line (05 §3.2).
  const staged = useStore(stage.now).tableTop !== PLAIN_STAGE.tableTop && mode === 'tv';
  // A screen on touch waited for the stage's chunk; a device switched to touch asks for it now.
  useEffect(() => {
    if (touch) loadTouchStage().catch(() => undefined);
  }, [touch]);
  const around = useStore(touch ? touchStage : NOWHERE);
  const notice = useStore(touch ? stage.parts.notice : NOWHERE);
  const hasLine = useHasTitleLine(header, stage);
  const shown = touch ? hasLine : section !== null;
  const accounts = shown && section === 'home' ? said : 0;
  const account = accounts > 0 ? own : null;
  // At most two in all (05 §4.5): with two accounts' under All accounts, the update waits.
  const update = shown && offer !== null && accounts < 2 ? props.updates : undefined;
  const banners = accounts + (update === undefined ? 0 : 1) + (notice === null ? 0 : 1);
  return (
    <div
      ref={frame}
      class={cx(
        styles.shell,
        shown && styles.withHeader,
        shown && LAYOUT_CLASS[layout],
        shown && collapsed && styles.collapsed,
        banners > 0 && styles.withBanner,
        banners > 1 && styles.twoBanners,
      )}
    >
      {around !== null && <around.LightLayer stage={stage} word={word} />}
      {!touch ? (
        <Header model={header} layout={staged ? 'stage' : layout} />
      ) : (
        shown && around !== null && <around.TitleLine model={header} stage={stage} word={word} />
      )}
      {banners > 0 && (
        <BannerHost hidden={covered}>
          {notice !== null && around !== null && <around.TouchNotice line={notice} />}
          {account !== null && <account.View />}
          {update !== undefined && <UpdateBanner updates={update} />}
        </BannerHost>
      )}
      {props.children}
      {around !== null && <around.TouchTable model={header} stage={stage} />}
      {props.staging && (touch || !shown) && <StagingBadge />}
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
      {dialogs.map((dialog, i) => (
        <DialogFrame
          key={dialog.key}
          dialog={dialog}
          top={i === dialogs.length - 1}
          overlays={overlays}
        />
      ))}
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

/**
 * A dialog on its scrim. A press on the scrim itself never takes the DOM focus out of the trap
 * (05 §5.3 rule 1: one focus, always). A popover (`top-end`) and a phone's Sheet (UI-06a) are
 * light layers: a click or tap on the scrim outside them closes them as Back does (05 §5.2 row 2),
 * the focus back on the opener. A centred dialog asks for an answer and stays (05 §4.16).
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
  const popover = dialog.spec.placement === 'top-end';
  const onMouseDown = (event: MouseEvent): void => {
    pressedScrim.current = event.target === event.currentTarget;
    if (pressedScrim.current) event.preventDefault();
  };
  const onClick = (event: MouseEvent): void => {
    const onScrim = pressedScrim.current && event.target === event.currentTarget;
    pressedScrim.current = false;
    const light = popover || (frame.current !== null && holdsSheet(frame.current));
    if (onScrim && light && top) overlays.closeTopDialog();
  };
  return (
    // The scrim isn't a control: keys reach the dialog through the focus engine, and Back closes it.
    <div
      class={cx(styles.scrim, popover && styles.topEnd)}
      aria-hidden={top ? undefined : true}
      onMouseDown={onMouseDown}
      onClick={onClick}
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
