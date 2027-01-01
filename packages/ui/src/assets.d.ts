// Files Vite turns into modules (04 §1.5): an imported SVG is its URL (the icon sprite, UI-02a),
// and `?raw` gives a file's text (tests read the stylesheets and the sprite). apps/web gets the
// same declarations from `vite/client`; this package has no Vite dependency of its own.
declare module '*.svg' {
  const url: string;
  export default url;
}

declare module '*?raw' {
  const text: string;
  export default text;
}

interface ImportMetaEnv {
  /**
   * The Android app's page (ADR-0021 §2); on the web it is a literal `false`, so the build drops what it
   * guards and the web's files have nothing of it (apps/web/vite.config.ts). Only for a word or a row that
   * the web never has: everything else is one interface. Write it as a spread in a list or an object, or as
   * an early return: those leave no byte.
   */
  readonly SALON_ANDROID: boolean;
  /** Vite's own, for the tests. */
  readonly [key: string]: unknown;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
