// CSS Modules (04 §3.2): Vite gives each `*.module.css` scoped class names. apps/web gets the same
// declaration from `vite/client`; this package has no Vite dependency of its own.
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

/** The Android build's own stylesheet, imported for its effect (shell/underlay/, AND-05a). */
declare module '*/underlay.css';
