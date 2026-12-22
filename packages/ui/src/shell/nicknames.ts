// The saved accounts' nicknames, for a screen that names another account (US-67, US-69): a list's
// foot and a channel's sources in Live TV, a card on Home. From `AppContext.accounts`, so they
// follow a rename; an account removed meanwhile has none.
import type { AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { useMemo } from 'preact/hooks';
import { useApp } from './context.ts';
import type { AccountPages } from './types.ts';
import { useStore } from './use-store.ts';

const NO_ACCOUNTS: AccountPages['list'] = writable([]);

/** The nickname of a saved account; undefined for one that isn't saved any more. */
export function useNicknames(): (id: AccountId) => string | undefined {
  const list = useStore(useApp().accounts?.list ?? NO_ACCOUNTS);
  return useMemo(
    () => (id: AccountId) => list.find((account) => account.id === id)?.nickname,
    [list],
  );
}
