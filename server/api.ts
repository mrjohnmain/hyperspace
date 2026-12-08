/**
 * The server's own routes, shared by the packaged server and the dev server:
 *
 *   /auth/login, /auth/callback, /auth/logout   signing in with Google (when it's set up)
 *   /api/me                                      who's signed in, and whether anyone has to be
 *   /api/bookmarks                               the signed-in person's list: GET, or PUT to replace it
 *   /api/fetch                                   the site proxy, signed-in only when sign-in is set up, and throttled
 *   /robots.txt                                  asks crawlers to keep out
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseBookmarks } from '../src/app/bookmarks';
import { createAuth, type Auth, type AuthOptions } from './auth';
import { clientAddress, isSameOrigin, readJson, sendJson, type RequestContext } from './http';
import { createProxyMiddleware, type ProxyOptions } from './proxy';
import { Store, type User } from './store';
import { Throttle, WindowLimit, type ThrottleOptions } from './throttle';

export interface ApiOptions {
  proxy?: ProxyOptions;
  throttle?: Partial<ThrottleOptions>;
  /** Sign-in with Google. Without it, the app is open to whoever can reach it, as for local use. */
  auth?: AuthOptions & { /** The accounts database file, or ':memory:'. */ database: string };
  trustProxy?: boolean;
}

export const PROXY_PATH = '/api/fetch';
const MAX_BOOKMARKS = 500;
const MAX_BOOKMARKS_BYTES = 256 * 1024;
/** Saves of the list, per person per minute: editing is a handful, a script would be many. */
const SAVES_PER_MINUTE = 120;
const ROBOTS = 'User-agent: *\nDisallow: /\n';

export interface Api {
  /** Serves the request if it's one of these routes; false otherwise. */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  readonly authRequired: boolean;
  close(): void;
}

function proxyRefusal(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  // Marked as the proxy's own answer, so the app can tell it from the site's.
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Proxy-Error': '1', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(message);
}

export function createApi(options: ApiOptions = {}): Api {
  const context: RequestContext = { trustProxy: !!options.trustProxy };
  const store = options.auth ? new Store(options.auth.database) : null;
  const auth: Auth | null = store && options.auth ? createAuth(store, { ...options.auth, trustProxy: context.trustProxy }) : null;
  const throttle = new Throttle(options.throttle);
  const saves = new WindowLimit(SAVES_PER_MINUTE, 60_000);
  const proxy = createProxyMiddleware(options.proxy);
  const timers = [
    setInterval(() => throttle.sweep(), 60_000),
    ...(store ? [setInterval(() => store.pruneSessions(), 60 * 60_000)] : []),
  ];
  timers.forEach((timer) => timer.unref());

  /** The signed-in user, or a refusal sent and null. */
  const requireUser = (req: IncomingMessage, res: ServerResponse): User | null => {
    const user = auth?.userOf(req) ?? null;
    if (!user) sendJson(res, 401, { error: 'Sign in first' });
    return user;
  };

  async function bookmarks(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!store || !auth) return sendJson(res, 404, { error: 'Accounts are not set up on this server' });
    const user = requireUser(req, res);
    if (!user) return;
    if (req.method === 'GET') return sendJson(res, 200, { bookmarks: store.bookmarks(user.id) });
    if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, PUT' });
    // Same-origin, and JSON, which a form on another site can't send without asking first.
    if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Cross-site requests are not allowed' });
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return sendJson(res, 415, { error: 'Send JSON' });
    if (!saves.allow(`u:${user.id}`)) return sendJson(res, 429, { error: 'Too many saves; slow down' }, { 'Retry-After': '30' });
    const read = await readJson(req, res, MAX_BOOKMARKS_BYTES);
    if (!read.ok && read.problem === 'too-big') return sendJson(res, 413, { error: `At most ${MAX_BOOKMARKS_BYTES / 1024} KB` });
    const body = (read.ok ? read.value : null) as { bookmarks?: unknown } | null;
    if (!body || !Array.isArray(body.bookmarks)) return sendJson(res, 400, { error: 'Expected { "bookmarks": [...] }' });
    if (body.bookmarks.length > MAX_BOOKMARKS) return sendJson(res, 413, { error: `At most ${MAX_BOOKMARKS} bookmarks` });
    const { bookmarks: list } = parseBookmarks(body.bookmarks);
    store.setBookmarks(user.id, list);
    sendJson(res, 200, { bookmarks: list });
  }

  async function fetchThrough(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let key: string;
    if (auth) {
      const user = auth.userOf(req);
      if (!user) return proxyRefusal(res, 401, 'Sign in to use the proxy');
      key = `u:${user.id}`;
    } else {
      key = `ip:${clientAddress(req, context)}`;
    }
    let gone = false;
    res.on('close', () => {
      gone = true;
    });
    const admission = await throttle.admit(key, () => !gone);
    if (!admission.ok) {
      if (gone) return;
      return proxyRefusal(res, 429, admission.reason, { 'Retry-After': String(admission.retryAfterS) });
    }
    const release = () => admission.release(Number(res.getHeader('Content-Length') ?? 0));
    if (gone) return release();
    res.on('close', release);
    proxy(req, res);
  }

  return {
    authRequired: !!auth,
    handle(req, res) {
      const { pathname } = new URL(req.url ?? '/', 'http://local.invalid');
      if (pathname === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
        res.end(ROBOTS);
        return true;
      }
      if (!pathname.startsWith('/api/') && !pathname.startsWith('/auth/')) return false;
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (pathname.startsWith('/auth/')) {
        if (auth?.handle(req, res)) return true;
        sendJson(res, 404, { error: 'Sign-in is not set up on this server' });
        return true;
      }
      const failed = () => {
        if (res.headersSent) res.destroy();
        else sendJson(res, 500, { error: 'Server error' });
      };
      switch (pathname) {
        case '/api/me': {
          const user = auth?.userOf(req) ?? null;
          sendJson(res, 200, { authRequired: !!auth, user: user && { name: user.name, email: user.email, picture: user.picture } });
          return true;
        }
        case '/api/bookmarks':
          bookmarks(req, res).catch(failed);
          return true;
        case PROXY_PATH:
          fetchThrough(req, res).catch(failed);
          return true;
        default:
          sendJson(res, 404, { error: 'Not found' });
          return true;
      }
    },
    close() {
      timers.forEach((timer) => clearInterval(timer));
      store?.close();
    },
  };
}

/** The server's settings, from its environment. Sign-in needs all three Google settings, or none. */
export function apiOptionsFromEnv(env: NodeJS.ProcessEnv): ApiOptions {
  const trustProxy = env.VRB_TRUST_PROXY === '1';
  const number = (name: string) => {
    const value = env[name];
    if (value === undefined || value === '') return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} should be a number above 0`);
    return parsed;
  };
  const throttle: Partial<ThrottleOptions> = {};
  const rate = number('VRB_PROXY_RATE');
  const burst = number('VRB_PROXY_BURST');
  const megabytes = number('VRB_PROXY_MB_PER_MIN');
  if (rate) throttle.rate = rate;
  if (burst) throttle.burst = burst;
  if (megabytes) throttle.byteRate = (megabytes * 1024 * 1024) / 60;

  const google = { clientId: env.VRB_GOOGLE_CLIENT_ID, clientSecret: env.VRB_GOOGLE_CLIENT_SECRET, publicUrl: env.VRB_PUBLIC_URL };
  const given = Object.entries(google).filter(([, value]) => value);
  if (given.length && given.length < 3) {
    const missing = Object.entries({ VRB_GOOGLE_CLIENT_ID: google.clientId, VRB_GOOGLE_CLIENT_SECRET: google.clientSecret, VRB_PUBLIC_URL: google.publicUrl })
      .filter(([, value]) => !value)
      .map(([name]) => name);
    throw new Error(`Sign-in with Google needs ${missing.join(' and ')} as well`);
  }
  if (google.publicUrl) new URL(google.publicUrl);
  return {
    proxy: { allowPrivate: env.VRB_ALLOW_PRIVATE === '1' },
    throttle,
    trustProxy,
    ...(given.length === 3
      ? {
          auth: {
            clientId: google.clientId as string,
            clientSecret: google.clientSecret as string,
            publicUrl: google.publicUrl as string,
            allowedEmails: (env.VRB_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
            database: env.VRB_DATABASE || 'log-inn.db',
          },
        }
      : {}),
  };
}
