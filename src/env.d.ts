/// <reference types="svelte" />
/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __BUILD_NAME__: string;

interface ImportMetaEnv {
  /** Address of the login function. */
  readonly VITE_LOGIN_URL?: string;
  /** Address of the sync server; only the tests change it. */
  readonly VITE_SYNC_URL?: string;
}
