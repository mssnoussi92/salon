// The entry of the page in the Android app (AND-03), in place of ../main.ts (vite.android.config.ts).
import '@salon/ui/styles.css';
import { SALON_NATIVE_GLOBAL, type SalonNativePort } from '@salon/core/ports';
import { startAndroid } from './start.ts';

void startAndroid({
  browser: { window, document, location, history, navigator, screen, crypto, performance },
  port: Reflect.get(window, SALON_NATIVE_GLOBAL) as SalonNativePort | undefined,
  buildId: import.meta.env.SALON_BUILD_ID,
  // A classic worker from a literal `new URL(…)`, as in ../main.ts.
  worker: () => new Worker(new URL('./data-worker.ts', import.meta.url)),
});
