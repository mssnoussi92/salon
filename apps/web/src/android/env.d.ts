interface ImportMetaEnv {
  /** The Android build. On the web a literal `false`, so that what it guards leaves no byte there. */
  readonly SALON_ANDROID: boolean;
  /** This build's ID (vite.android.config.ts): the page's address has none, unlike the web's. */
  readonly SALON_BUILD_ID: string;
}
