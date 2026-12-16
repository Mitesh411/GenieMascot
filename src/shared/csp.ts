/**
 * Content-Security-Policy definitions (SEC-02).
 *
 * - `PRODUCTION_CSP` is the policy committed in `mascot.html` / `dashboard.html` and the
 *   policy enforced via `webRequest.onHeadersReceived` when `app.isPackaged`.
 *   It contains NO `'unsafe-inline'` in `script-src` and NO `localhost` origins.
 * - `DEV_CSP` is injected by the Vite dev server only (see `vite.config.ts`), because
 *   `@vitejs/plugin-react` needs an inline Fast-Refresh preamble and an HMR websocket.
 *
 * `style-src 'unsafe-inline'` is retained because React/Framer Motion apply inline
 * `style` attributes; styles cannot execute script.
 */

export const DEV_SERVER_ORIGIN = 'http://localhost:5173';
export const DEV_SERVER_WS_ORIGIN = 'ws://localhost:5173';

const BASE_DIRECTIVES: Record<string, string> = {
  'default-src': "'self'",
  'script-src': "'self'",
  'style-src': "'self' 'unsafe-inline'",
  'img-src': "'self' data:",
  'font-src': "'self' data:",
  'connect-src': "'self'",
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'none'",
};

function serialize(directives: Record<string, string>): string {
  return Object.entries(directives)
    .map(([key, value]) => `${key} ${value}`)
    .join('; ');
}

/** Strict policy for packaged/production renderers. */
export const PRODUCTION_CSP = serialize(BASE_DIRECTIVES);

/** Header-only variant: `frame-ancestors` is ignored inside `<meta>` tags. */
export const PRODUCTION_CSP_HEADER = `${PRODUCTION_CSP}; frame-ancestors 'none'`;

/** Relaxed policy for the local Vite dev server only. Never shipped in packaged builds. */
export const DEV_CSP = serialize({
  ...BASE_DIRECTIVES,
  'script-src': `'self' 'unsafe-inline' ${DEV_SERVER_ORIGIN}`,
  'connect-src': `'self' ${DEV_SERVER_ORIGIN} ${DEV_SERVER_WS_ORIGIN}`,
});
