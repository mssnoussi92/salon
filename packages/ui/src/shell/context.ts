// The one context provider (04 §2.3: "One AppContext provider carries the platform, services and
// i18n. Nothing else is global").
import type { UiMode } from '@salon/core/ports';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import { createImagePipeline, type ImagePipeline } from '../components/image-pipeline.ts';
import type { AppContext } from './types.ts';
import { useStore } from './use-store.ts';

const Context = createContext<AppContext | null>(null);

/** Provided by the shell around every screen and overlay. */
export const AppContextProvider = Context.Provider;

/** The app context, for views that open a dialog or a toast; screen models get it at creation. */
export function useApp(): AppContext {
  const context = useContext(Context);
  if (context === null) throw new Error('useApp() is used outside the shell');
  return context;
}

/**
 * The UI mode, for a view that picks its layout from it (US-15; 05 P1: one layout family per
 * mode). The view renders again when the mode switches, keeping its state (US-15 AC4).
 */
export function useUiMode(): UiMode {
  return useStore(useApp().ui.mode);
}

/** The pipeline of a page rendered outside the shell: a component's own test. */
let standalone: ImagePipeline | undefined;

/**
 * The image pipeline (US-30) the kit's `Artwork` loads through: the root's, from the context.
 * Outside the shell (a component's own test, an app context without one), one shared pipeline
 * with the same 6-at-a-time queue, desktop sizes and no timeout.
 */
export function useImagePipeline(): ImagePipeline {
  const images = useContext(Context)?.images;
  if (images !== undefined) return images;
  standalone ??= createImagePipeline();
  return standalone;
}
