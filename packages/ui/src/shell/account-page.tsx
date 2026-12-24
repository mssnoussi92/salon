// A page that reads its route's account (US-69; ADR-0020 §12; 05 §4.8, §4.9): the film's, the
// series' and the player's screens. With no `acc`, or the account in use's own, the page is as
// before. With another saved account's, its model and its view get an app context where that
// account stands in the account in use's place, so nothing below needs to know:
// - the catalogue is that account's (CORE-19e `AccountCatalogues.of`: each call under a `lookup`
//   hold), and `active` is that account, for its plays and its library keys;
// - an error offers its Replace details and Check account, and words its expiry and its screens;
// - the library is that account's server's (US-69b): the app's own when the account in use is on
//   that server too, else the one CORE-11c's AccountsLibrary keeps, so ☆, the resume point, the
//   watched marks and "Remove from Continue watching" read and write there. The page's route waited
//   for it (account-routes.ts `acrossAccounts`); when its chunk didn't load there is none, so ☆
//   and the resume point don't show rather than show the wrong server's;
// - what it shows is judged by that server's content-language choices too (ADR-0019 §3): the
//   player's previous and next film come from its category list.
// With two or more saved accounts, `useAccountName()` gives the page its account's nickname for the
// end of its meta line, the account in use's too; null with one. In the lazy chunks only.
import type { AccountId } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { createContext, type ComponentType } from 'preact';
import { useContext } from 'preact/hooks';
import { ACCOUNT_PARAM } from './account-routes.ts';
import { AppContextProvider } from './context.ts';
import { defineScreen } from './screen.ts';
import type {
  AccountPages,
  AppContext,
  AppServices,
  PageAccount,
  RouteParams,
  ScreenModel,
  ScreenModule,
  ScreenProps,
} from './types.ts';
import { useStore } from './use-store.ts';

type Active = ReadableStore<PageAccount | null>;

const NO_NAME: ReadableStore<string | null> = writable(null);
const AccountName = createContext(NO_NAME);

/** The nickname the page ends its meta line with: null with one saved account (US-69 AC8). */
export const useAccountName = (): string | null => useStore(useContext(AccountName));

interface Page {
  readonly ctx: AppContext;
  readonly active: Active;
  readonly name: ReadableStore<string | null>;
}

/** The nickname of the page's account (`id`), or of the account in use, with two or more saved. */
const nameOf = (accounts: AccountPages, id: string | undefined): ReadableStore<string | null> =>
  derived([accounts.list], ([list]) => {
    if (list.length < 2) return null;
    const own = list.find((each) => (id === undefined ? each.isActive : each.id === id));
    return own?.nickname ?? null;
  });

/** The app context of a page of `account`, which isn't the one in use. */
function contextOf(
  ctx: AppContext,
  accounts: AccountPages,
  account: PageAccount,
  inUse: PageAccount | null,
): AppContext {
  const { id, libraryKey } = account;
  const { library: own, languages: ownChoices, ...rest } = ctx.services;
  const sameServer = inUse?.libraryKey === libraryKey;
  const lists = sameServer ? null : (rest.across?.loaded() ?? null);
  const library = sameServer ? own : lists?.library.of(libraryKey);
  // Another server's choices are the lists' to end, never a page's. Without them, the account in
  // use's still hide what the household hides.
  const languages =
    lists === null ? ownChoices : { ...lists.languages.of(libraryKey), dispose: () => undefined };
  const services: AppServices = {
    ...rest,
    ...(library === undefined ? {} : { library }),
    ...(languages === undefined ? {} : { languages }),
    catalogue: accounts.catalogue(id),
    accountStatus: derived(
      [accounts.list],
      ([list]) => list.find((each) => each.id === id)?.status ?? null,
    ),
  };
  return {
    ...ctx,
    services,
    replaceActive: writable(accounts.replace(id)),
    statusActive: writable(accounts.status(id)),
  };
}

/**
 * The catalogue and the library that the item of `account` is read from, on a page of `page` (`ctx`
 * is its own): the player on a copy that the person chose (CORE-20). Never the page's under another
 * account's name: one that is no longer saved has a catalogue that answers nothing, and no library.
 */
export const servicesOf =
  (ctx: AppContext, page: AccountId) =>
  (account: AccountId): Pick<AppServices, 'catalogue' | 'library'> => {
    const { accounts } = ctx;
    if (accounts === undefined || account === page) return ctx.services;
    const its = accounts.find(account);
    return its === null
      ? { catalogue: accounts.catalogue(account) }
      : contextOf(ctx, accounts, its, accounts.find(page)).services;
  };

function pageOf(ctx: AppContext, params: RouteParams, inUse: Active): Page {
  const { accounts } = ctx;
  if (accounts === undefined) return { ctx, active: inUse, name: NO_NAME };
  const id = params[ACCOUNT_PARAM];
  const now = inUse.get();
  if (id === undefined || id === now?.id) {
    return { ctx, active: inUse, name: nameOf(accounts, undefined) };
  }
  // The navigation opens Home for an account no longer saved (account-routes.ts): never the one
  // in use's catalogue under another account's name.
  const account = accounts.find(id);
  if (account === null) throw new Error('the route names an account that is not saved');
  return {
    ctx: contextOf(ctx, accounts, account, now),
    active: writable(account),
    name: nameOf(accounts, id),
  };
}

export interface AccountScreen<M extends ScreenModel> {
  /** The account in use. */
  readonly inUse: Active;
  /** The page's model, over the page's context; `active`: the account the page reads. */
  createModel(ctx: AppContext, params: RouteParams, active: Active): M;
  readonly View: ComponentType<ScreenProps<M>>;
}

/** Declares a screen whose route may name its account (`defineScreen` for the others). */
export function accountScreen<M extends ScreenModel>(screen: AccountScreen<M>): ScreenModule {
  const pages = new WeakMap<M, Page>();
  const { View } = screen;
  return defineScreen<M>({
    createModel(ctx, params) {
      const page = pageOf(ctx, params, screen.inUse);
      const model = screen.createModel(page.ctx, params, page.active);
      pages.set(model, page);
      return model;
    },
    View({ model }) {
      const page = pages.get(model);
      if (page === undefined) return <View model={model} />;
      return (
        <AppContextProvider value={page.ctx}>
          <AccountName.Provider value={page.name}>
            <View model={model} />
          </AccountName.Provider>
        </AppContextProvider>
      );
    },
  });
}
