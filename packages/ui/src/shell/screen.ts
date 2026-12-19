// Screens as lazy chunks (03 §3.4.9; 04 B7).
import type { ScreenModel, ScreenModule } from './types.ts';

/**
 * Declares a screen for a route's `load`. It keeps the model and view types paired where the
 * screen is written, and gives the route table the plain `ScreenModule` it stores.
 */
export function defineScreen<M extends ScreenModel>(screen: ScreenModule<M>): ScreenModule {
  // Erasing M is safe: the shell only ever passes View the model this module's createModel made.
  return screen as unknown as ScreenModule;
}
