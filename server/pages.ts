/**
 * The site's pages, and what each may do. The app lives at /app/; around it are the plain pages
 * that say what it is: the landing page at /, /about/, /contact/, /privacy/ and /terms/. The build (vite.config.ts)
 * and the packaged server (app.ts) both read this, so the two can't disagree.
 */

/** Where the app is. Sign-in, invitations and the like come back here. */
export const APP_PATH = '/app/';

/** The pages built, by their source file, which is also where they're served from. */
export const PAGES = ['index.html', 'about/index.html', 'contact/index.html', 'privacy/index.html', 'terms/index.html', 'app/index.html'] as const;

/** The pages a visitor can reach without the trailing slash, sent on to the address with it. */
export const PAGE_DIRECTORIES = ['/app', '/about', '/contact', '/privacy', '/terms'] as const;

/**
 * The app's policy. Pictures and fonts come through the proxy (or as data: and blob: URLs made
 * from what it fetched), each site is read in a same-origin srcdoc frame, and the app sets styles
 * on elements as it goes.
 */
export const APP_CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
  "font-src 'self' data:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
  "connect-src 'self'; frame-src 'self' about:; object-src 'none'";

/**
 * The plain pages' policy: their own stylesheets, scripts, pictures and fonts (from /site/ and
 * the build's /assets/), fetches to this server only (the contact form's /api/contact), and
 * nothing inline, framed or from anywhere else.
 */
export const SITE_CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; script-src 'self'; " +
  "connect-src 'self'; form-action 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'";

/** Only an HTTP header can say who may frame a page, so the server adds this to either policy. */
export const FRAME_ANCESTORS = "frame-ancestors 'self'";

/** Whether a page (a path such as `/app/index.html` or `app/index.html`) is the app's. */
export const isAppPage = (path: string): boolean => /^\/?app\/(index\.html)?$/.test(path);

/** The policy for a page, by its path. */
export const cspFor = (path: string): string => (isAppPage(path) ? APP_CSP : SITE_CSP);

/** The same address with a trailing slash, for a page asked for without one; null otherwise. */
export function withTrailingSlash(url: string): string | null {
  const at = url.search(/[?#]/);
  const pathname = at < 0 ? url : url.slice(0, at);
  if (!(PAGE_DIRECTORIES as readonly string[]).includes(pathname)) return null;
  return `${pathname}/${at < 0 ? '' : url.slice(at)}`;
}
