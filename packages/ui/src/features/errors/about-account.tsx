// Around an error panel that is about one saved account, which may not be the one in use: grouped
// Live TV's (US-67), another server's lists in Content languages (US-68). The panel then words that
// account's expiry and offers its Replace details and its Status (US-08, US-50), which AppErrorPanel
// reads from the app context. In the lazy screens only.
import type { AccountId } from '@salon/core/domain';
import { derived, writable } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { AppContextProvider, useApp } from '../../shell/context.ts';
import type { AppContext } from '../../shell/types.ts';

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

/** The panel inside is about the account `id`; null, or one account saved: the one in use's. */
export function AboutAccount(props: {
  readonly id: AccountId | null;
  readonly children: ComponentChildren;
}) {
  const ctx = useApp();
  const { id } = props;
  const about = useMemo(() => contextAbout(ctx, id), [ctx, id]);
  return <AppContextProvider value={about}>{props.children}</AppContextProvider>;
}
