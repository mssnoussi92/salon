// An AppError in the app's words, everywhere errors appear (US-51a; 05 §4.14.1 "Panel in place",
// "Check-card message"): the kit's ErrorPanel with the error table's condition, title, sentence and
// actions, and Details with the code, the operation and the time. A screen passes the actions it
// can do; the table's others are left out, in the table's order, so the first shown takes the focus.
// The table's automatic parts and the account's facts (US-51b), in one place for every screen: an
// offline panel presses its own Try again once the device is back online (03 §6.1), and an error
// about the active account takes its expiry and the screens it reports from its last status (the
// account check's own card passes its facts itself). Replace details (US-08) and Check account (US-50)
// are the panel's own too: an error about the account in use (refused, expired, disabled; not the
// account check's) opens that account's replace form (`AppContext.replaceActive`) or its Status
// (`AppContext.statusActive`), unless the screen handles them itself. `AboutAccount` around a panel
// makes it about another saved account. It lives here, not in a file of its own: the build made that
// one a chunk too small to compress, which every screen that uses it paid for (CHORE-PLAYER-15).
import {
  describeError,
  placeOf,
  type ErrorAction,
  type ErrorCondition,
  type ErrorContext,
} from '@salon/core/app';
import type { AccountId, AccountStatus, AppError } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { ErrorPanel, type PanelAction } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { AppContextProvider, useApp, useUiMode } from '../../shell/context.ts';
import type { AppContext } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { actionLabel, errorWords } from './words.ts';

/** What the screen does for each action it can offer. */
type ErrorHandlers = Partial<Readonly<Record<ErrorAction, () => void>>>;

export interface AppErrorPanelProps {
  /** The panel's focus zone; the screen focuses it (05 §4.14.1). */
  readonly id: string;
  readonly error: AppError;
  /** What the screen knows: a channel, after the first frame, another account to switch to… */
  readonly context?: ErrorContext;
  readonly on: ErrorHandlers;
  /** A screen's own label for an action ("Open in VLC", per device, US-45). */
  readonly labels?: Partial<Readonly<Record<ErrorAction, string>>>;
  /** What failed to load, "Couldn't load ‹Action›": the title where the condition lets it. */
  readonly title?: string;
  /** Before each action's focus ID (`retry`, `back`), where two panels share a screen. */
  readonly prefix?: string;
  /** `role="alert"` (05 §7.3); default true. */
  readonly alert?: boolean;
  /** The kit's compact panel, over another view (US-51c: above the player's bottom row). */
  readonly compact?: boolean;
}

const twoDigits = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));

/** "21:40:13" on the device's clock: Details' time (05 §4.14.1), the same in every language. */
function clockTime(at: number): string {
  const date = new Date(at);
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}:${twoDigits(date.getSeconds())}`;
}

/** No status known: a test's shell, or the root before an account opened. */
const NO_STATUS: ReadableStore<AccountStatus | null> = writable(null);

/** No replace form or Status: a test's shell, or no account in use. */
const NO_PATH: ReadableStore<string | null> = writable(null);

/** The active account's facts an error's words use (US-51b): its expiry, the screens it reports. */
function accountFacts(status: AccountStatus | null): ErrorContext {
  if (status === null) return {};
  const facts: { -readonly [K in keyof ErrorContext]: ErrorContext[K] } = {};
  if (typeof status.expiresAt === 'number') facts.expiresAt = status.expiresAt;
  if (status.maxConnections !== undefined) facts.maxConnections = status.maxConnections;
  return facts;
}

/**
 * 03 §6.1 DEVICE_OFFLINE "Waits for the `online` event": the panel's own Try again, once each time
 * the device comes back online while it shows. The latest handler is pressed (a screen's handlers
 * are new at each render).
 */
function useRetryWhenOnline(
  waits: boolean,
  online: ReadableStore<boolean> | undefined,
  retry: (() => void) | undefined,
): void {
  const latest = useRef(retry);
  latest.current = retry;
  const can = waits && retry !== undefined;
  useEffect(() => {
    if (!can || online === undefined) return undefined;
    return online.subscribe((now) => {
      if (now) latest.current?.();
    });
  }, [can, online]);
}

type ErrorSaysProps = Pick<
  AppErrorPanelProps,
  'error' | 'context' | 'on' | 'labels' | 'title' | 'prefix'
>;

/** What a panel shows of an error: the player draws it on the wall and the table (05 §4.14). */
export interface ErrorSays {
  readonly condition: ErrorCondition;
  readonly title: string;
  readonly sentence: string;
  readonly actions: readonly PanelAction[];
  /** Behind Details: "HTTP 521 · play · 21:40:13". */
  readonly details: string;
}

/** `ctx`: the app's context as the error's account sees it (`useAccountContext`). */
export function useErrorSays(props: ErrorSaysProps, ctx: AppContext): ErrorSays {
  const translator = useTranslator();
  const tv = useUiMode() === 'tv';
  const { clock, services, navigation, replaceActive, statusActive } = ctx;
  const { error, prefix = '' } = props;
  // The time the error reached the screen: a new error gets its own.
  const at = useMemo(() => clock.now(), [clock, error]);
  const status = useStore(services.accountStatus ?? NO_STATUS);
  const replacePath = useStore(replaceActive ?? NO_PATH);
  const statusPath = useStore(statusActive ?? NO_PATH);
  // The account check's card is about the account being checked, not the active one (US-04).
  const inUse = placeOf(error.op) !== 'check';
  const account = inUse ? accountFacts(status) : {};
  const description = describeError(error, { tv, ...account, ...props.context });
  const words = errorWords(description, translator, props.title);
  useRetryWhenOnline(description.whenOnline, services.online, props.on.retry);
  // US-08: the account in use's new details, where the table offers Replace details; US-50: its
  // Status, where the table offers Check account. A screen's own handler wins.
  const own: { -readonly [A in ErrorAction]?: () => void } = {};
  if (inUse && replacePath !== null) own.replace = () => void navigation.navigate(replacePath);
  if (inUse && statusPath !== null) {
    own['check-account'] = () => void navigation.navigate(statusPath);
  }
  const on: ErrorHandlers = { ...own, ...props.on };
  const actions: PanelAction[] = [];
  for (const action of description.actions) {
    const onPress = on[action];
    if (onPress === undefined) continue;
    actions.push({
      id: `${prefix}${action}`,
      label: props.labels?.[action] ?? actionLabel(action, translator, description.condition),
      onPress,
    });
  }
  return {
    condition: description.condition,
    title: words.title,
    sentence: words.sentence,
    actions,
    details: `${description.details} · ${clockTime(at)}`,
  };
}

export function AppErrorPanel(props: AppErrorPanelProps) {
  const says = useErrorSays(props, useApp());
  return (
    <ErrorPanel
      id={props.id}
      title={says.title}
      sentence={says.sentence}
      actions={says.actions}
      details={says.details}
      {...(props.alert === undefined ? {} : { alert: props.alert })}
      {...(props.compact === true ? { compact: true } : {})}
    />
  );
}

/** The app context of an error about `id`: its Replace details, its Status and its facts. */
function contextAbout(ctx: AppContext, id: AccountId | null): AppContext {
  const { accounts } = ctx;
  if (accounts === undefined || id === null) return ctx;
  return {
    ...ctx,
    services: {
      ...ctx.services,
      accountStatus: derived(
        [accounts.list],
        ([list]) => list.find((account) => account.id === id)?.status ?? null,
      ),
    },
    replaceActive: writable(accounts.replace(id)),
    statusActive: writable(accounts.status(id)),
  };
}

/** The app's context for an error about `id`, in the account that `AboutAccount` would give it. */
export function useAccountContext(id: AccountId | null): AppContext {
  const ctx = useApp();
  return useMemo(() => contextAbout(ctx, id), [ctx, id]);
}

/**
 * Around an error panel that is about one saved account, which may not be the one in use: grouped
 * Live TV's (US-67), another server's lists in Content languages (US-68), the channel list over the
 * video. The panel then words that account's expiry and offers its Replace details and its Status
 * (US-08, US-50). `id` null, or one account saved: the one in use's.
 */
export function AboutAccount(props: {
  readonly id: AccountId | null;
  readonly children: ComponentChildren;
}) {
  return (
    <AppContextProvider value={useAccountContext(props.id)}>{props.children}</AppContextProvider>
  );
}
