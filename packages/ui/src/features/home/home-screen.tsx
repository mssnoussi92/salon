// Home (S09, `#/home`; US-16; 05 §4.5): the first screen after the login. The model is one, whatever
// the device (home-model.ts); its look is the TV's or the page's (views.ts), whose chunk the route
// loaded with this one. Another look chosen in Settings loads its own here.
import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useUiMode } from '../../shell/context.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { expiryLineOf } from '../accounts/expiry-banner.tsx';
import { ModelContext } from './cards.tsx';
import { createHomeModel, type HomeModel } from './home-model.ts';
import type { HomeDeps, HomeMemory } from './types.ts';
import { viewOf } from './views.ts';

function HomeView(props: ScreenProps<HomeModel> & { readonly Line?: ComponentType | undefined }) {
  const { model, Line } = props;
  // The expiry line stands with Home's first row only (05 §4.5 item 4): the TV says when another is up.
  const [first, setFirst] = useState(true);
  const part = viewOf(useUiMode());
  const views = useStore(part.views);
  useEffect(() => {
    // One that doesn't come is asked for again when Home opens next (lazy-part.ts).
    if (views === null) part.load().catch(() => undefined);
  }, [part, views]);
  if (views === null) return null;
  return (
    <ModelContext.Provider value={model}>
      {Line !== undefined && first && <Line />}
      <views.View model={model} onFirstRow={setFirst} />
    </ModelContext.Provider>
  );
}

/** Home's screen, for the active account (`deps`), with what the feature keeps for it (`memory`). */
export function homeScreen(deps: HomeDeps, memory: HomeMemory): ScreenModule {
  const ExpiryLine = deps.expiry?.view(expiryLineOf);
  return defineScreen({
    createModel: (ctx) => createHomeModel(ctx, deps, memory),
    View: (props: ScreenProps<HomeModel>) => <HomeView {...props} Line={ExpiryLine} />,
  });
}
