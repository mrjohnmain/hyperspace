/**
 * Signing in with Google, by the OpenID Connect code flow, done on the server: the browser is sent
 * to Google, comes back with a one-time code, and the server swaps that for the person's identity
 * using the app's client secret. The browser never sees a Google token, only a session cookie.
 *
 *  - `state` ties Google's answer to the sign-in this browser started, so no one else's can be slipped in
 *  - PKCE ties the code to this server's request, so an intercepted code is no use
 *  - `nonce` ties the identity to this sign-in, so an old one can't be replayed
 *  - the ID token comes straight from Google over TLS, in return for the client secret, so as
 *    Google's own guidance says its signature needn't be checked; its claims still are
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Store, User } from './store';
import { SESSION_TTL_MS } from './store';
import { APP_PATH } from './pages';
import { clientAddress, cookies, isSameOrigin, redirect, sendJson, serializeCookie, type RequestContext } from './http';
import { WindowLimit } from './throttle';

export interface AuthOptions {
  clientId: string;
  clientSecret: string;
  /** Where the app is reached, such as https://inn.example.com; Google returns people to it. */
  publicUrl: string;
  /** Addresses, or domains written as @example.com, that may sign in. Empty lets any Google account. */
  allowedEmails?: string[];
  /** Overridable for tests, which stand in for Google. */
  authorizeUrl?: string;
  tokenUrl?: string;
  fetchFn?: typeof fetch;
  trustProxy?: boolean;
}

const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const FLOW_COOKIE = 'vrb_signin';
/** Long enough to choose an account and consent, short enough not to linger. */
const FLOW_TTL_S = 600;
/** Sign-in attempts allowed from one address, per window. */
const SIGNIN_LIMIT = 20;
const SIGNIN_WINDOW_MS = 10 * 60 * 1000;

const random = () => randomBytes(32).toString('base64url');
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function sameSecret(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** What an ID token says, without its signature checked: see the note at the top. */
export function idTokenClaims(idToken: string): Record<string, unknown> | null {
  const payload = idToken.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

export function emailAllowed(email: string, allowed: readonly string[]): boolean {
  if (!allowed.length) return true;
  const address = email.toLowerCase();
  return allowed.some((entry) => {
    const rule = entry.trim().toLowerCase();
    return rule.startsWith('@') ? address.endsWith(rule) : address === rule;
  });
}

/**
 * Where to go back to after signing in, if it's somewhere of ours: a path on this site, not
 * another site's address in disguise (`//evil.test`, `/\\evil.test`), and not back into sign-in.
 */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.length > 2048) return null;
  if (raw.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, 'http://local.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'http://local.invalid' || url.pathname.startsWith('/auth/')) return null;
  return url.pathname + url.search + url.hash;
}

/** The sign-in address that comes back to `path` afterwards. */
export const signInPath = (path: string) => `/auth/login?return=${encodeURIComponent(path)}`;

export interface Auth {
  /** Handles /auth/* routes; false for anything else. */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  /** The signed-in user making this request, if any. Given the response, renews the cookie as the session is kept going. */
  userOf(req: IncomingMessage, res?: ServerResponse): Promise<User | null>;
  /** The name the session cookie goes by. */
  readonly cookieName: string;
  /** Tells the browser to forget the session cookie, as when the account has gone. */
  clearCookie(res: ServerResponse): void;
}

export function createAuth(store: Store, options: AuthOptions): Auth {
  const base = new URL(options.publicUrl);
  const secure = base.protocol === 'https:';
  // __Host- cookies must be Secure, on the whole host, and can't be set by a subdomain.
  const cookieName = secure ? '__Host-vrb_session' : 'vrb_session';
  const redirectUri = new URL('/auth/callback', base).href;
  const fetchFn = options.fetchFn ?? fetch.bind(globalThis);
  const allowed = options.allowedEmails ?? [];
  const attempts = new WindowLimit(SIGNIN_LIMIT, SIGNIN_WINDOW_MS);
  const context: RequestContext = { trustProxy: !!options.trustProxy };

  const sessionCookie = (value: string, maxAgeS: number) =>
    serializeCookie(cookieName, value, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAgeS });
  // Lax, because Google's return to the callback is a navigation from another site.
  const flowCookie = (value: string, maxAgeS: number) =>
    serializeCookie(FLOW_COOKIE, value, { httpOnly: true, secure, sameSite: 'Lax', path: '/auth', maxAgeS });

  /** Back to the app, saying why: it didn't work, the account isn't allowed, they backed out, or too many tries. */
  const failed = (res: ServerResponse, reason: 'failed' | 'denied' | 'cancelled' | 'busy') => {
    res.setHeader('Set-Cookie', flowCookie('', 0));
    redirect(res, `${APP_PATH}?signin=${reason}`);
  };

  function start(req: IncomingMessage, res: ServerResponse): void {
    if (!attempts.allow(clientAddress(req, context))) return failed(res, 'busy');
    const [state, verifier, nonce] = [random(), random(), random()];
    const back = safeReturnPath(new URL(req.url ?? '/', base).searchParams.get('return'));
    const url = new URL(options.authorizeUrl ?? GOOGLE_AUTHORIZE);
    url.search = new URLSearchParams({
      client_id: options.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: challengeOf(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    // Where to return to rides along in the flow cookie, so it can't be swapped on the way back from Google.
    const flow = [state, verifier, nonce, ...(back ? [Buffer.from(back).toString('base64url')] : [])].join('.');
    res.setHeader('Set-Cookie', flowCookie(flow, FLOW_TTL_S));
    redirect(res, url.href);
  }

  async function finish(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const query = new URL(req.url ?? '/', base).searchParams;
    const [state, verifier, nonce, encodedBack] = (cookies(req)[FLOW_COOKIE] ?? '').split('.');
    const code = query.get('code');
    // Declining on Google's page comes back as an error, which isn't a failure of ours.
    if (query.get('error')) return failed(res, query.get('error') === 'access_denied' ? 'cancelled' : 'failed');
    if (!state || !verifier || !nonce || !code || !sameSecret(state, query.get('state') ?? '')) return failed(res, 'failed');

    let claims: Record<string, unknown> | null = null;
    try {
      const response = await fetchFn(options.tokenUrl ?? GOOGLE_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: options.clientId,
          client_secret: options.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return failed(res, 'failed');
      const body = (await response.json()) as { id_token?: unknown };
      claims = typeof body.id_token === 'string' ? idTokenClaims(body.id_token) : null;
    } catch {
      return failed(res, 'failed');
    }
    const now = Date.now() / 1000;
    const ok =
      !!claims &&
      GOOGLE_ISSUERS.has(String(claims.iss)) &&
      claims.aud === options.clientId &&
      typeof claims.exp === 'number' &&
      claims.exp > now &&
      typeof claims.sub === 'string' &&
      typeof claims.nonce === 'string' &&
      sameSecret(claims.nonce, nonce) &&
      typeof claims.email === 'string' &&
      claims.email_verified === true;
    if (!ok || !claims) return failed(res, 'failed');
    const email = claims.email as string;
    if (!emailAllowed(email, allowed)) return failed(res, 'denied');
    const user = await store.signedIn({
      sub: claims.sub as string,
      email,
      name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : email,
      ...(typeof claims.picture === 'string' ? { picture: claims.picture } : {}),
    });
    const token = await store.createSession(user.id);
    res.setHeader('Set-Cookie', [flowCookie('', 0), sessionCookie(token, SESSION_TTL_MS / 1000)]);
    redirect(res, (encodedBack && safeReturnPath(Buffer.from(encodedBack, 'base64url').toString('utf8'))) || APP_PATH);
  }

  async function signOut(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // A POST from our own page only, so that another site can't sign people out.
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Cross-site requests are not allowed' });
    const token = cookies(req)[cookieName];
    if (token) await store.endSession(token);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.writeHead(204).end();
  }

  return {
    cookieName,
    clearCookie(res) {
      res.setHeader('Set-Cookie', sessionCookie('', 0));
    },
    async userOf(req, res) {
      const token = cookies(req)[cookieName];
      if (!token) return null;
      // The session lasts from when it was last used, so the cookie has to as well, or the browser drops it first.
      return store.sessionUser(token, () => {
        if (res && !res.headersSent) res.appendHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000));
      });
    },
    handle(req, res) {
      const { pathname } = new URL(req.url ?? '/', base);
      if (pathname === '/auth/login') {
        start(req, res);
        return true;
      }
      if (pathname === '/auth/callback') {
        finish(req, res).catch(() => failed(res, 'failed'));
        return true;
      }
      if (pathname === '/auth/logout') {
        signOut(req, res).catch(() => {
          if (res.headersSent) res.destroy();
          else sendJson(res, 500, { error: 'Server error' });
        });
        return true;
      }
      return false;
    },
  };
}
