// functions of the old (plain JS) app that React code may call
export {};
// set at build time by vite.config.ts: the version number (package.json), the id of this build and its time
declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;
declare const __APP_BUILT_AT__: string;
declare global {
  interface Window {
    /** back-button layer for a sheet / sub-page: returns the function to call when the app closes it itself (see src/features/shell/back-nav.ts) */
    pushBackLayer?: (close: () => void) => () => void;
    showToast?: (message: string, type?: 'info' | 'success' | 'error') => void;
  }
}
