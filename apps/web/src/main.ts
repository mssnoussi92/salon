// The page's entry (03 §3.4.10; UI-01, WSK-01): the global stylesheet, then the composition root
// (app.ts) with this page and its data worker. Only apps/ imports the platform adapters (03 §3.1
// rule 4). No top-level await (04 §7.6 G8).
// The design system's global stylesheet comes first, so every CSS Module after it can override
// it at equal specificity (UI-02a).
import '@salon/ui/styles.css';
import { startApp } from './app.ts';
import { fetchVersionJson, recoverStart, runningBuild } from './updates.ts';

// A failed start (no catalogue loaded) loads another deployed build once, if there is one
// (CORE-13); otherwise the page stays empty. The worker's own failure shows "Salon can't start"
// (app.ts).
void startApp(
  { window, document, location, history, navigator, screen, crypto, performance },
  // 04 §1.5 B3: a classic worker (no `type: 'module'`); Vite builds it as one IIFE file from this
  // literal `new URL(…, import.meta.url)`. Its boot message carries the device profile's limits.
  { worker: () => new Worker(new URL('./data-worker.ts', import.meta.url)) },
).catch(() =>
  recoverStart({
    running: runningBuild(),
    fetchVersion: fetchVersionJson,
    session: () => window.sessionStorage,
    reload: () => location.reload(),
  }),
);
