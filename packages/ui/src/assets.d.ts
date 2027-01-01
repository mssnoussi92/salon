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

/** The Android build's own stylesheet, imported for its effect (shell/underlay/, AND-05a). */
declare module '*/underlay.css';
