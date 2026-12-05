/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set to "true" to show the 1-click demo login buttons in production builds. */
  readonly VITE_ENABLE_DEMO?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
