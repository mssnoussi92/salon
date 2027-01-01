interface ImportMetaEnv {
  /** As in packages/ui/src/assets.d.ts, which says how to use it. */
  readonly SALON_ANDROID: boolean;
  /** This build's ID (vite.android.config.ts): the page's address has none, unlike the web's. */
  readonly SALON_BUILD_ID: string;
}
