// What the tests of the touch stage (UI-13c) and of the laptop's (UI-13b) share: a shell over small
// screens that say their title, their slot, their choices and their wall through the hooks, one account
// or several, and the handles on what stands around the screen. Imported by tests only (happy-dom and
// the browser).
import type { Countdown } from '@salon/core/app';
import { writable, type Clock, type InputAction, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { act } from 'preact/test-utils';
import { Button } from '../../components/button.tsx';
import { Sheet } from '../../components/overlays.tsx';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell, type ShellOptions } from '../create-shell.ts';
import { FocusZone } from '../focus/index.ts';
import { engineFocusKeeper } from '../focus-keeper.ts';
import { defineScreen } from '../screen.ts';
import type {
  CategoryChoices,
  NoticeLine,
  StageSpec,
  TableSlot,
  TitleLine,
  WallSays,
} from '../stage/types.ts';
import {
  useCategoryChoices,
  useNoticeLine,
  useStage,
  useTableSlot,
  useTitleLine,
  useWall,
} from '../stage/use-stage.ts';
import type {
  AccountSwitcher,
  FeatureModule,
  HeaderAccountsView,
  HeaderAccountView,
  RouteDef,
  ScreenModel,
  SwitcherOpening,
} from '../types.ts';
import { bindUiModeRoot, createUiMode } from '../ui-mode.ts';
import { useStore } from '../use-store.ts';

export const sync = (fn: () => void): void => void act(fn);

const NOW = new Date(2026, 11, 22, 21, 40, 30).getTime();
const clock: Clock = { now: () => NOW, monotonic: () => NOW, after: () => () => undefined };

/** What a test screen says to the frame around it; the test changes it while the screen is up. */
export interface Said {
  readonly title?: TitleLine;
  readonly slot?: TableSlot;
  readonly choices?: CategoryChoices;
  readonly notice?: NoticeLine;
  readonly stage?: StageSpec;
  readonly wall?: WallSays;
}

/** A screen with two keys, then what the test puts in it. */
function testScreen(says: ReturnType<typeof writable<Said>>, body?: ComponentChildren) {
  return defineScreen({
    createModel: (): ScreenModel => ({ dispose: () => undefined }),
    View: () => {
      const said = useStore(says);
      useTitleLine(said.title ?? null);
      useTableSlot(said.slot ?? null);
      useCategoryChoices(said.choices ?? null);
      useNoticeLine(said.notice ?? null);
      useStage(said.stage ?? null);
      useWall(said.wall ?? null);
      return (
        <section>
          <FocusZone id="row" layout="row">
            {['a', 'b'].map((id) => (
              <Button key={id} id={id} label={id.toUpperCase()} />
            ))}
          </FocusZone>
          {body}
        </section>
      );
    },
  });
}

export const route = (
  pattern: string,
  says: ReturnType<typeof writable<Said>>,
  more: Partial<RouteDef> = {},
  body?: ComponentChildren,
): RouteDef => ({
  pattern,
  load: () => Promise.resolve(testScreen(says, body)),
  ...more,
});

export const account = (
  nickname = 'Living room',
  countdown: Countdown = { band: 'later', minutesLeft: 40 * 24 * 60 },
): HeaderAccountView => ({
  nickname,
  maskedHost: 'http://pro•••:8080',
  status: { state: 'active', expiresAt: NOW + (countdown.minutesLeft ?? 0) * 60_000, checkedAt: 0 },
  countdown,
  checking: false,
});

const SWITCHER = { title: 'Accounts', other: 'Other account' };

/** A stand-in for the accounts' sheet (features/accounts/switcher.tsx): one row that closes it. */
function standInSwitcher(): AccountSwitcher & { readonly openings: SwitcherOpening[] } {
  const openings: SwitcherOpening[] = [];
  return {
    openings,
    canSwitch: writable(true),
    open(ctx, opening) {
      openings.push(opening);
      ctx.overlays.openDialog({
        labelledBy: 'switcher-title',
        ...(opening.onClose === undefined ? {} : { onClose: opening.onClose }),
        render: (close) => (
          <Sheet
            id="switcher"
            titleId="switcher-title"
            title={SWITCHER.title}
            onClose={close}
            defaultChild="switcher.other"
          >
            <Button id="switcher.other" label={SWITCHER.other} onPress={close} />
          </Sheet>
        ),
      });
    },
  };
}

export interface TouchOptions {
  readonly i18n: I18n;
  readonly routes: readonly RouteDef[];
  readonly mode?: UiMode;
  readonly active?: HeaderAccountView;
  /** Two or more saved accounts: the view the button names (US-69). */
  readonly several?: HeaderAccountsView;
  readonly staging?: boolean;
  readonly dir?: 'ltr' | 'rtl';
  /** Defaults to one that stands still. */
  readonly clock?: Clock;
  readonly overrides?: Partial<ShellOptions>;
}

export function startTouch(options: TouchOptions) {
  const element = document.createElement('div');
  document.body.append(element);
  const dir = writable(options.dir ?? 'ltr');
  const engine = createFocusEngine({ dir, defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.mode ?? 'touch' });
  const unbind = bindUiModeRoot(ui.state, document.documentElement);
  // The engine follows a DOM focus that moved by itself (a tap), as the app wires it (app.ts).
  const follow = (event: FocusEvent): void => {
    if (event.target instanceof Element) engine.followDom(event.target);
  };
  document.addEventListener('focusin', follow);
  const switcher = standInSwitcher();
  const active = writable<HeaderAccountView | null>(options.active ?? account());
  const several = writable<HeaderAccountsView | null>(options.several ?? null);
  const features: FeatureModule[] = [{ id: 'test', routes: options.routes }];
  const shell: Shell = createShell({
    env: { staging: options.staging ?? false },
    clock: options.clock ?? clock,
    i18n: options.i18n,
    ui,
    features,
    root: '/home',
    header: { account: { active, several } },
    switcher,
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...options.overrides,
  });
  sync(() => shell.mount(element));
  const one = (selector: string): HTMLElement | null => element.querySelector(selector);
  return {
    shell,
    element,
    ui,
    switcher,
    active,
    several,
    go: (path: string): void => sync(() => void shell.context.navigation.navigate(path)),
    path: (): string => shell.context.navigation.path.get(),
    press: (action: InputAction): void =>
      sync(() => void shell.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' })),
    /** The focused node's ID, the screen's scope written `s`. */
    focused: (): string | undefined => engine.focused.get()?.id.replace(/^s\d+\//, 's/'),
    line: () => one('header'),
    title: () => one('header p'),
    accounts: () => one('header [aria-haspopup="dialog"]') as HTMLButtonElement | null,
    tabs: () => [...element.querySelectorAll<HTMLButtonElement>('nav button')],
    dialogs: () => [...element.querySelectorAll<HTMLElement>('[role="dialog"]')],
    item: (id: string) => one(`[data-focus-id$="${id}"]`),
    /** A tap as a browser makes it: the press focuses what is under the finger, then the click. */
    tap(target: Element | null | undefined): void {
      if (target === null || target === undefined) throw new Error('nothing to tap');
      sync(() => {
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        target.dispatchEvent(down);
        if (!down.defaultPrevented) target.closest<HTMLElement>('button, [tabindex]')?.focus();
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
    },
    button: (name: string, within: ParentNode = element) =>
      [...within.querySelectorAll<HTMLButtonElement>('button')].find(
        (found) => found.textContent === name || found.getAttribute('aria-label') === name,
      ),
    stop(): void {
      sync(() => shell.unmount());
      unbind();
      document.removeEventListener('focusin', follow);
      element.remove();
    },
  };
}

export type TouchShell = ReturnType<typeof startTouch>;
