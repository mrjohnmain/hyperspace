/**
 * The server's own routes, shared by the packaged server and the dev server:
 *
 *   /auth/login, /auth/callback, /auth/logout   signing in with Google (when it's set up)
 *   /api/me                                      who's signed in, their settings, and whether anyone has to be
 *   /api/settings                                the signed-in person's settings: GET, or PUT to change them
 *   /api/state                                   where they were and how they like things: GET, or PUT some of it
 *   /api/profile                                 PUT the name they go by, which friends see
 *   /api/account                                 DELETE the account and everything kept with it
 *   /api/bookmarks                               the signed-in person's list: GET, or PUT to replace it
 *   /api/feeds, /api/feeds/:id                   their feeds: GET, POST to add one, DELETE to remove one
 *   /api/feed?url=                               a feed's recent items, read on the server (no account needed)
 *   /api/friends …                               friends, invitations, and friends' shared bookmarks
 *   /friends/confirm?token=                      the link in an invitation email, a page rather than JSON
 *   /api/fetch                                   the site proxy, signed-in only when sign-in is set up, and throttled
 *   /api/site-request                             a site form/Ajax request, under the proxy's policy and cookie jar
 *   /api/contact                                 the contact form: POST a message, emailed to `contactEmail` (no account needed)
 *   /robots.txt                                  asks crawlers to keep out
 *
 * Everything that changes something needs a same-origin request, and JSON where there's a body,
 * which a form or script on another site can't send.
 */
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseBookmarks } from '../src/app/bookmarks';
import { isAvatarStateValue, MAX_AVATAR_STATE_LENGTH } from '../src/scene/avatars/catalog';
import { createAuth, emailAllowed, signInPath, type Auth, type AuthOptions } from './auth';
import { FeedError, FeedReader, type FeedReaderOptions, type ParsedFeed } from './feeds';
import { clientAddress, isSameOrigin, readJson, redirect, sendJson, type RequestContext } from './http';
import { contactEmail, createMailer, inviteEmail, type MailTransport, type SmtpOptions } from './mailer';
import { APP_PATH } from './pages';
import { createProxyMiddleware, type ProxyOptions } from './proxy';
import {
  cleanDisplayName,
  ENVIRONMENTS,
  hashToken,
  isTreeDensity,
  MAX_NAME_LENGTH,
  isStateName,
  LAYOUTS,
  openStore,
  SHARE_MODES,
  STATE_NAMES,
  type Environment,
  type Invite,
  type Layout,
  type MysqlConfig,
  type ShareMode,
  type StateName,
  type Store,
  type User,
  type UserSettings,
} from './store';
import { Throttle, WindowLimit, type ThrottleOptions } from './throttle';
import { JarStore } from './cookieJar';
import { siteFetch } from './siteFetch';
import { ProxyError } from './proxy';
import { jarKey, jarToken } from './siteJar';
import { JarRequestLocks } from './siteLocks';

export interface ApiOptions {
  proxy?: ProxyOptions;
  throttle?: Partial<ThrottleOptions>;
  /**
   * Sign-in with Google, and the accounts that come with it. Without it, the app is open to
   * whoever can reach it, as for local use. Accounts are kept in MySQL when `mysql` is given,
   * otherwise in the SQLite file `database`; or in `store`, made already, as the tests do.
   */
  auth?: AuthOptions & { /** The accounts database file, or ':memory:'. */ database: string; mysql?: MysqlConfig; store?: Store };
  /** How email is sent: SMTP, a transport given in code, or, with neither, written to the log. */
  mail?: { transport?: MailTransport; smtp?: SmtpOptions; from?: string; log?: (line: string) => void };
  /** Where the contact form's messages go. Without it, they're refused, unless email is only being written to the log. */
  contactEmail?: string;
  feeds?: FeedReaderOptions;
  limits?: Partial<Limits>;
  trustProxy?: boolean;
  /** The clock, for the tests. */
  now?: () => number;
}

interface Limits {
  maxFeeds: number;
  /** Invitation emails one person can send a day, sending one again included. */
  invitesPerDay: number;
  /** Contact form messages from one address an hour, and from everyone together a day. */
  contactPerHour: number;
  contactPerDay: number;
}

export const PROXY_PATH = '/api/fetch';
const SITE_REQUEST_PATH = '/api/site-request';
const SITE_REQUEST_BYTES = 256 * 1024;
const MAX_SITE_REQUEST_BYTES = SITE_REQUEST_BYTES * 2;
const MAX_SITE_BODY_BYTES = SITE_REQUEST_BYTES;
const MAX_SITE_FIELDS = 400;
const MAX_FIELD_NAME_CHARS = 1024;
const MAX_FIELD_VALUE_CHARS = 16384;
const MAX_SITE_URL_CHARS = 4096;
const BODY_TIMEOUT_MS = 15_000;
const AJAX_MAX_BYTES = 4 * 1024 * 1024;
const FORM_MAX_BYTES = 12 * 1024 * 1024;
const MAX_BOOKMARKS = 500;
const MAX_BOOKMARKS_BYTES = 256 * 1024;
/** Bodies of the small requests: settings, a feed, an invitation. */
const MAX_SMALL_BYTES = 4 * 1024;
/** The most each piece of kept state may take, as JSON: where you were is the biggest by far. */
const MAX_STATE_VALUE_BYTES: Record<StateName, number> = { session: 64 * 1024, ignore: 16 * 1024, speed: 16 * 1024, splash: 16 * 1024, help: 1024, avatar: MAX_AVATAR_STATE_LENGTH };
/** A save of the state: every piece at its largest, and room for the names. */
const MAX_STATE_BYTES = Object.values(MAX_STATE_VALUE_BYTES).reduce((sum, n) => sum + n, 0) + 4 * 1024;
/** Saves of the list, settings, state or feeds, per person per minute: editing is a handful, a script would be many. */
const SAVES_PER_MINUTE = 120;
const DAY_MS = 24 * 60 * 60 * 1000;
export const INVITE_DAYS = 7;
const DEFAULT_LIMITS: Limits = { maxFeeds: 20, invitesPerDay: 10, contactPerHour: 5, contactPerDay: 100 };
/** A contact message's body: up to 5000 characters, any of which may take several bytes, and its escapes. */
const MAX_CONTACT_BYTES = 32 * 1024;
const CONTACT_PATH = '/api/contact';
const HOUR_MS = 60 * 60 * 1000;
/** The landing, about and contact pages may be indexed, with what they're drawn with; nothing else. */
const ROBOTS = ['User-agent: *', 'Allow: /$', 'Allow: /about/', 'Allow: /contact/', 'Allow: /privacy/', 'Allow: /terms/', 'Allow: /site/', 'Allow: /assets/', 'Allow: /logo.svg', 'Disallow: /', ''].join('\n');
const CONFIRM_PATH = '/friends/confirm';

export interface Api {
  /** Serves the request if it's one of these routes; false otherwise. */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  readonly authRequired: boolean;
  /** Settles once the accounts database is open, failing if it can't be. Requests wait for it anyway. */
  readonly ready: Promise<void>;
  close(): Promise<void>;
}

function proxyRefusal(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  // Marked as the proxy's own answer, so the app can tell it from the site's.
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Proxy-Error': '1', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(message);
}

function plainReply(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(message);
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:".]+(?:\.[^\s@<>()[\]\\,;:".]+)+$/;

/** A plausible address, lowercased, or null. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || /[\u0000-\u001f\u007f]/.test(email) || !EMAIL.test(email)) return null;
  return email;
}

const iso = (ms: number) => new Date(ms).toISOString();
const publicUser = (user: User) => ({ id: user.id, name: user.name, email: user.email, picture: user.picture });
const sentInvite = (invite: Invite) => ({ id: invite.id, email: invite.toEmail, createdAt: iso(invite.createdAt) });

interface Accounts {
  store: Store;
  auth: Auth;
}

export function createApi(options: ApiOptions = {}): Api {
  const context: RequestContext = { trustProxy: !!options.trustProxy };
  const now = options.now ?? Date.now;
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const authOptions = options.auth;
  const accounts: Promise<Accounts> | null = authOptions
    ? (async () => {
        const store = authOptions.store ?? (await openStore({ database: authOptions.database, mysql: authOptions.mysql }, now));
        return { store, auth: createAuth(store, { ...authOptions, trustProxy: context.trustProxy }) };
      })()
    : null;
  // Handled here so a database that won't open isn't an unhandled rejection; `ready` and each request still see it.
  accounts?.catch(() => undefined);
  const ready = accounts ? accounts.then(() => undefined) : Promise.resolve();
  const mailer = createMailer(options.mail);
  const throttle = new Throttle(options.throttle);
  const saves = new WindowLimit(SAVES_PER_MINUTE, 60_000, now);
  const invites = new WindowLimit(limits.invitesPerDay, DAY_MS, now);
  const contactsFrom = new WindowLimit(limits.contactPerHour, HOUR_MS, now);
  const contactsAll = new WindowLimit(limits.contactPerDay, DAY_MS, now);
  // Site form/basket state lives only in this process, in jars partitioned by browser jar token and caller.
  const siteJar = options.proxy?.jar ?? new JarStore({ jarTtlMs: 2 * 60 * 60 * 1000, maxJarLifetimeMs: 24 * 60 * 60 * 1000 });
  const jarLocks = new JarRequestLocks();
  const proxyOptions: ProxyOptions = { ...(options.proxy ?? {}), jar: siteJar, locks: jarLocks };
  const proxy = createProxyMiddleware(proxyOptions);
  const feedReader = new FeedReader({ proxy: options.proxy, now, ...options.feeds });
  const timers = [
    setInterval(() => throttle.sweep(), 60_000),
    setInterval(() => siteJar.sweep(), 60_000),
    ...(accounts ? [setInterval(() => accounts.then(({ store }) => store.pruneSessions()).catch(() => undefined), 60 * 60_000)] : []),
  ];
  timers.forEach((timer) => timer.unref());

  /** The accounts and the signed-in user, or a refusal sent and null. */
  async function signedIn(req: IncomingMessage, res: ServerResponse): Promise<(Accounts & { user: User }) | null> {
    if (!accounts) {
      sendJson(res, 404, { error: 'Accounts are not set up on this server' });
      return null;
    }
    const found = await accounts;
    const user = await found.auth.userOf(req, res);
    if (!user) {
      sendJson(res, 401, { error: 'Sign in first' });
      return null;
    }
    return { ...found, user };
  }

  const methodNotAllowed = (res: ServerResponse, allow: string) => sendJson(res, 405, { error: 'Method not allowed' }, { Allow: allow });

  /** Checks a change is from our own page, and not one too many. Sends the refusal and returns false if not. */
  function changeAllowed(req: IncomingMessage, res: ServerResponse, user: User, json: boolean): boolean {
    // Same-origin, and JSON, which a form on another site can't send without asking first.
    if (!isSameOrigin(req)) {
      sendJson(res, 403, { error: 'Cross-site requests are not allowed' });
      return false;
    }
    if (json && !String(req.headers['content-type'] ?? '').startsWith('application/json')) {
      sendJson(res, 415, { error: 'Send JSON' });
      return false;
    }
    if (!saves.allow(`u:${user.id}`)) {
      sendJson(res, 429, { error: 'Too many changes; slow down' }, { 'Retry-After': '30' });
      return false;
    }
    return true;
  }

  /** A small JSON object body, or a refusal sent and null. */
  async function smallBody(req: IncomingMessage, res: ServerResponse, maxBytes = MAX_SMALL_BYTES): Promise<Record<string, unknown> | null> {
    const read = await readJson(req, res, maxBytes);
    if (!read.ok && read.problem === 'too-big') {
      sendJson(res, 413, { error: `At most ${maxBytes / 1024} KB` });
      return null;
    }
    const value = read.ok ? read.value : null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      sendJson(res, 400, { error: 'Expected a JSON object' });
      return null;
    }
    return value as Record<string, unknown>;
  }

  async function me(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = accounts ? await accounts : null;
    const user = found ? await found.auth.userOf(req, res) : null;
    const settings = found && user ? await found.store.settings(user.id) : null;
    sendJson(res, 200, {
      authRequired: !!accounts,
      user: user && { name: user.name, email: user.email, picture: user.picture },
      ...(settings ? { settings } : {}),
    });
  }

  async function settings(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method === 'GET') return sendJson(res, 200, await store.settings(user.id));
    if (req.method !== 'PUT') return methodNotAllowed(res, 'GET, PUT');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res);
    if (!body) return;
    const changes: Partial<UserSettings> = {};
    for (const [key, value] of Object.entries(body)) {
      if (key === 'environment') {
        if (!(ENVIRONMENTS as readonly unknown[]).includes(value)) return sendJson(res, 400, { error: `environment should be one of ${ENVIRONMENTS.join(', ')}` });
        changes.environment = value as Environment;
      } else if (key === 'shareMode') {
        if (!(SHARE_MODES as readonly unknown[]).includes(value)) return sendJson(res, 400, { error: `shareMode should be one of ${SHARE_MODES.join(', ')}` });
        changes.shareMode = value as ShareMode;
      } else if (key === 'layout') {
        if (!(LAYOUTS as readonly unknown[]).includes(value)) return sendJson(res, 400, { error: `layout should be one of ${LAYOUTS.join(', ')}` });
        changes.layout = value as Layout;
      } else if (key === 'treeDensity') {
        if (!isTreeDensity(value)) return sendJson(res, 400, { error: 'treeDensity should be a whole number from 0 to 4' });
        changes.treeDensity = value;
      } else {
        return sendJson(res, 400, { error: `Unknown setting "${key.slice(0, 40)}"` });
      }
    }
    sendJson(res, 200, await store.setSettings(user.id, changes));
  }

  /**
   * Where the person was and how they like things, kept by name. PUT saves only the names given,
   * null forgetting one; a name that isn't known, or a value too big, refuses the whole save.
   */
  async function state(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method === 'GET') return sendJson(res, 200, { state: await store.state(user.id) });
    if (req.method !== 'PUT') return methodNotAllowed(res, 'GET, PUT');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res, MAX_STATE_BYTES);
    if (!body) return;
    const changes: Partial<Record<StateName, unknown>> = {};
    for (const [name, value] of Object.entries(body)) {
      if (!isStateName(name)) return sendJson(res, 400, { error: `Unknown state "${name.slice(0, 40)}"; expected ${STATE_NAMES.join(', ')}` });
      if (value === undefined) continue;
      const limit = MAX_STATE_VALUE_BYTES[name];
      if (value !== null && Buffer.byteLength(JSON.stringify(value)) > limit) {
        const allowance = name === 'avatar' ? `${limit} bytes` : `${limit / 1024} KB`;
        return sendJson(res, 413, { error: `${name} should be at most ${allowance}` });
      }
      // Avatar is a closed catalog, not arbitrary JSON. Unknown strings, trimmed/case-changed ids, numbers and objects are refused rather than stored and later ignored.
      if (name === 'avatar' && value !== null && !isAvatarStateValue(value)) return sendJson(res, 400, { error: `avatar should be null or one of the catalog avatars` });
      changes[name] = value;
    }
    await store.setState(user.id, changes);
    sendJson(res, 200, { ok: true });
  }

  /** The name someone goes by, which friends see. Their email is Google's, and stays as it is. */
  async function profile(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method !== 'PUT') return methodNotAllowed(res, 'PUT');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res);
    if (!body) return;
    const unknown = Object.keys(body).find((key) => key !== 'name');
    if (unknown !== undefined) return sendJson(res, 400, { error: `Unknown field "${unknown.slice(0, 40)}"` });
    const name = cleanDisplayName(body.name);
    if (!name) return sendJson(res, 400, { error: `Your name should be 1 to ${MAX_NAME_LENGTH} characters, on one line` });
    const updated = await store.setName(user.id, name);
    if (!updated) return sendJson(res, 401, { error: 'Sign in first' });
    sendJson(res, 200, { user: { name: updated.name, email: updated.email, picture: updated.picture } });
  }

  /**
   * Deletes the account and everything kept with it, once the body confirms it with the account's
   * email address (or DELETE), so that it can't be done by a slip. The session goes with it.
   */
  async function account(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user, auth } = found;
    if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res);
    if (!body) return;
    const confirm = typeof body.confirm === 'string' ? body.confirm.trim() : '';
    if (confirm !== 'DELETE' && confirm.toLowerCase() !== user.email.toLowerCase()) {
      return sendJson(res, 400, { error: 'To delete your account, confirm with your email address' });
    }
    await store.deleteUser(user.id);
    auth.clearCookie(res);
    res.writeHead(204).end();
  }

  async function bookmarks(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method === 'GET') return sendJson(res, 200, { bookmarks: await store.bookmarks(user.id) });
    if (req.method !== 'PUT') return methodNotAllowed(res, 'GET, PUT');
    if (!changeAllowed(req, res, user, true)) return;
    const read = await readJson(req, res, MAX_BOOKMARKS_BYTES);
    if (!read.ok && read.problem === 'too-big') return sendJson(res, 413, { error: `At most ${MAX_BOOKMARKS_BYTES / 1024} KB` });
    const body = (read.ok ? read.value : null) as { bookmarks?: unknown } | null;
    if (!body || !Array.isArray(body.bookmarks)) return sendJson(res, 400, { error: 'Expected { "bookmarks": [...] }' });
    if (body.bookmarks.length > MAX_BOOKMARKS) return sendJson(res, 413, { error: `At most ${MAX_BOOKMARKS} bookmarks` });
    const { bookmarks: list } = parseBookmarks(body.bookmarks);
    await store.setBookmarks(user.id, list);
    sendJson(res, 200, { bookmarks: list });
  }

  /** The key the proxy's throttle knows this caller by, or a refusal sent and null. */
  async function proxyCaller(req: IncomingMessage, res: ServerResponse): Promise<string | null> {
    if (!accounts) return `ip:${clientAddress(req, context)}`;
    const user = await (await accounts).auth.userOf(req, res);
    return user ? `u:${user.id}` : null;
  }

  /**
   * A feed, from the cache or fetched under the proxy's throttle. Sends the refusal and returns
   * null if it can't be had.
   */
  async function readFeed(res: ServerResponse, key: string, raw: string): Promise<{ url: string; feed: ParsedFeed } | null> {
    let url: string;
    try {
      url = FeedReader.normalize(raw);
    } catch (err) {
      sendJson(res, (err as FeedError).status ?? 400, { error: (err as Error).message });
      return null;
    }
    const cached = feedReader.cached(url);
    if (cached) return { url, feed: cached };
    let gone = false;
    const onClose = () => {
      gone = true;
    };
    res.on('close', onClose);
    const admission = await throttle.admit(key, () => !gone);
    if (!admission.ok) {
      if (!gone) sendJson(res, 429, { error: admission.reason }, { 'Retry-After': String(admission.retryAfterS) });
      return null;
    }
    let bytes = 0;
    try {
      const fetched = await feedReader.fetch(url);
      bytes = fetched.bytes;
      return { url, feed: fetched.feed };
    } catch (err) {
      if (err instanceof FeedError) sendJson(res, err.status, { error: err.message });
      else throw err;
      return null;
    } finally {
      admission.release(bytes);
      res.off('close', onClose);
    }
  }

  async function feed(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
    const site = req.headers['sec-fetch-site'];
    if (site === 'cross-site' || site === 'same-site') return sendJson(res, 403, { error: 'Cross-site requests are not allowed' });
    const key = await proxyCaller(req, res);
    if (!key) return sendJson(res, 401, { error: 'Sign in first' });
    const raw = new URL(req.url ?? '/', 'http://local.invalid').searchParams.get('url');
    if (!raw) return sendJson(res, 400, { error: 'Missing url parameter' });
    const result = await readFeed(res, key, raw);
    if (result) sendJson(res, 200, result.feed);
  }

  async function feeds(req: IncomingMessage, res: ServerResponse, id: number | null): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (id !== null) {
      if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE');
      if (!changeAllowed(req, res, user, false)) return;
      if (!(await store.removeFeed(user.id, id))) return sendJson(res, 404, { error: 'No such feed' });
      res.writeHead(204).end();
      return;
    }
    if (req.method === 'GET') return sendJson(res, 200, { feeds: await store.feeds(user.id) });
    if (req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res);
    if (!body) return;
    if (typeof body.url !== 'string' || !body.url.trim()) return sendJson(res, 400, { error: 'Expected { "url": "…" }' });
    if ((await store.feeds(user.id)).length >= limits.maxFeeds) return sendJson(res, 409, { error: `At most ${limits.maxFeeds} feeds` });
    const result = await readFeed(res, `u:${user.id}`, body.url);
    if (!result) return;
    const saved = await store.addFeed(user.id, { url: result.url, title: result.feed.title }, limits.maxFeeds);
    if (saved === 'full') return sendJson(res, 409, { error: `At most ${limits.maxFeeds} feeds` });
    sendJson(res, saved.added ? 201 : 200, { feed: saved.feed });
  }

  async function friendsList(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
    const [friends, sent, received] = await Promise.all([store.friends(user.id), store.sentInvites(user.id), store.receivedInvites(user.email)]);
    sendJson(res, 200, {
      friends: friends.map(publicUser),
      sent: sent.map(sentInvite),
      received: received.map((invite) => ({ id: invite.id, fromName: invite.fromName, fromEmail: invite.fromEmail, createdAt: iso(invite.createdAt) })),
    });
  }

  async function invite(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!changeAllowed(req, res, user, true)) return;
    const body = await smallBody(req, res);
    if (!body) return;
    const email = normalizeEmail(body.email);
    if (!email) return sendJson(res, 400, { error: 'That isn\'t an email address' });
    if (email === user.email.toLowerCase()) return sendJson(res, 400, { error: 'That\'s your own address' });
    if (!emailAllowed(email, authOptions?.allowedEmails ?? [])) return sendJson(res, 400, { error: 'That address can\'t sign in here' });
    if ((await store.friends(user.id)).some((friend) => friend.email.toLowerCase() === email)) return sendJson(res, 409, { error: 'You\'re already friends' });
    if (!invites.allow(`u:${user.id}`)) return sendJson(res, 429, { error: `At most ${limits.invitesPerDay} invitations a day` }, { 'Retry-After': '3600' });

    const token = randomBytes(32).toString('base64url');
    const expiresAt = now() + INVITE_DAYS * DAY_MS;
    const existing = await store.pendingInvite(user.id, email);
    // Asking again sends a new link, and the old one stops working: only its hash was kept, so it can't be sent again.
    const made = existing ? await store.renewInvite(existing.id, hashToken(token), expiresAt) : await store.createInvite(user.id, email, hashToken(token), expiresAt);
    if (!made) return sendJson(res, 409, { error: 'That invitation has just changed; try again' });
    const link = new URL(CONFIRM_PATH, authOptions!.publicUrl);
    link.searchParams.set('token', token);
    try {
      await mailer.send(inviteEmail({ inviterName: user.name, inviterEmail: user.email, to: email, link: link.href, days: INVITE_DAYS }));
    } catch (err) {
      if (!existing) await store.deleteInvite(made.id);
      console.error(`Couldn't send an invitation email: ${err instanceof Error ? err.message : String(err)}`);
      return sendJson(res, 502, { error: 'Couldn\'t send the email; try again later' });
    }
    sendJson(res, existing ? 200 : 201, { invite: sentInvite(made), resent: !!existing });
  }

  type Outcome = 'added' | 'invalid' | 'wrong-account' | 'expired';

  /** Accepts an invitation for the signed-in user, if it's theirs to accept. */
  async function accept(store: Store, user: User, invitation: Invite | null): Promise<Outcome> {
    if (!invitation || invitation.status !== 'pending' || invitation.fromUserId === user.id) return 'invalid';
    if (invitation.toEmail !== user.email.toLowerCase()) return 'wrong-account';
    if (invitation.expiresAt <= now()) return 'expired';
    return (await store.acceptInvite(invitation.id, user.id)) ? 'added' : 'invalid';
  }

  async function invitation(req: IncomingMessage, res: ServerResponse, id: number, action: 'accept' | null): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (action === 'accept' ? req.method !== 'POST' : req.method !== 'DELETE') return methodNotAllowed(res, action ? 'POST' : 'DELETE');
    if (!changeAllowed(req, res, user, false)) return;
    const invite = await store.invite(id);
    const mine = !!invite && invite.fromUserId === user.id;
    const toMe = !!invite && invite.toEmail === user.email.toLowerCase();
    // Someone else's invitation is answered as if it weren't there.
    if (!invite || invite.status !== 'pending' || !(action ? toMe : mine || toMe)) return sendJson(res, 404, { error: 'No such invitation' });
    if (action === 'accept') {
      const outcome = await accept(store, user, invite);
      if (outcome === 'expired') return sendJson(res, 410, { error: 'That invitation has expired' });
      if (outcome !== 'added') return sendJson(res, 404, { error: 'No such invitation' });
      const friend = await store.user(invite.fromUserId);
      return sendJson(res, 200, { friend: friend && publicUser(friend) });
    }
    if (!(await store.closeInvite(id, mine ? 'cancelled' : 'declined'))) return sendJson(res, 404, { error: 'No such invitation' });
    res.writeHead(204).end();
  }

  async function friend(req: IncomingMessage, res: ServerResponse, id: number, action: 'bookmarks' | null): Promise<void> {
    const found = await signedIn(req, res);
    if (!found) return;
    const { store, user } = found;
    if (action === 'bookmarks') {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
      // Not a friend, or no one at all, look the same.
      if (id === user.id || !(await store.areFriends(user.id, id))) return sendJson(res, 404, { error: 'Not a friend of yours' });
      const [them, theirSettings, list] = await Promise.all([store.user(id), store.settings(id), store.bookmarks(id)]);
      if (!them) return sendJson(res, 404, { error: 'Not a friend of yours' });
      const shared = (list ?? []).filter((bookmark) => theirSettings.shareMode === 'all' || bookmark.shared);
      return sendJson(res, 200, { name: them.name, shareMode: theirSettings.shareMode, bookmarks: shared });
    }
    if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE');
    if (!changeAllowed(req, res, user, false)) return;
    if (!(await store.unfriend(user.id, id))) return sendJson(res, 404, { error: 'Not a friend of yours' });
    res.writeHead(204).end();
  }

  /** The link in the email. Sign in first if need be, and come back here. */
  async function confirm(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') return plainReply(res, 405, 'Method not allowed', { Allow: 'GET' });
    if (!accounts) return plainReply(res, 404, 'Accounts are not set up on this server');
    const { store, auth } = await accounts;
    const token = new URL(req.url ?? '/', 'http://local.invalid').searchParams.get('token') ?? '';
    if (!token || token.length > 200) return redirect(res, `${APP_PATH}?friend=invalid`);
    const user = await auth.userOf(req, res);
    if (!user) return redirect(res, signInPath(`${CONFIRM_PATH}?token=${encodeURIComponent(token)}`));
    redirect(res, `${APP_PATH}?friend=${await accept(store, user, await store.inviteByTokenHash(hashToken(token)))}`);
  }

  /**
   * The contact form, open to anyone, signed in or not. `website` is a field people never see, so
   * a message with it filled in is from a bot: it's answered as if sent, and dropped.
   */
  async function contact(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    // Same-origin and JSON, as for every change: a form on another site can't post here.
    if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Cross-site requests are not allowed' });
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return sendJson(res, 415, { error: 'Send JSON' });
    const body = await smallBody(req, res, MAX_CONTACT_BYTES);
    if (!body) return;
    if (body.website !== undefined && body.website !== null && body.website !== '') return sendJson(res, 200, { ok: true });

    const invalid = (field: string, error: string) => sendJson(res, 400, { error, field });
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    // A line break in the name or address could add headers to the email: refused, not tidied.
    if (/[\r\n]/.test(name)) return invalid('name', 'Your name should be on one line');
    if (!name) return invalid('name', 'Please give your name');
    if (/[\u0000-\u001f\u007f]/.test(name)) return invalid('name', 'Your name has characters that can\'t be used');
    if (name.length > 100) return invalid('name', 'Your name should be at most 100 characters');
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    if (/[\r\n]/.test(rawEmail)) return invalid('email', 'Your email address should be on one line');
    if (!rawEmail) return invalid('email', 'Please give your email address, so we can reply');
    if (rawEmail.length > 254) return invalid('email', 'Your email address should be at most 254 characters');
    const email = normalizeEmail(rawEmail);
    if (!email) return invalid('email', 'That doesn\'t look like an email address');
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 10) return invalid('message', 'Your message should be at least 10 characters');
    if (message.length > 5000) return invalid('message', 'Your message should be at most 5000 characters');

    // Only email written to the log needs nowhere to go; real email does.
    const to = options.contactEmail;
    if (!to && mailer.kind !== 'log') return sendJson(res, 503, { error: 'The contact form isn\'t set up on this server.' });
    if (!contactsFrom.allow(`ip:${clientAddress(req, context)}`)) {
      return sendJson(res, 429, { error: 'You\'ve sent a few messages already. Please try again in an hour.' }, { 'Retry-After': '3600' });
    }
    if (!contactsAll.allow('all')) {
      return sendJson(res, 429, { error: 'The contact form is busy today. Please try again tomorrow.' }, { 'Retry-After': '3600' });
    }
    try {
      await mailer.send(contactEmail({ name, email, message, to: to ?? 'the contact address (contactEmail isn\'t set)' }));
    } catch (err) {
      console.error(`Couldn't send a contact message: ${err instanceof Error ? err.message : String(err)}`);
      return sendJson(res, 502, { error: 'Couldn\'t send your message; please try again later.' });
    }
    sendJson(res, 200, { ok: true });
  }

  async function fetchThrough(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const key = await proxyCaller(req, res);
    if (!key) return proxyRefusal(res, 401, 'Sign in to use the proxy');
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
    proxy(req, res, key);
  }

  /** Reads a small JSON body with a deadline, unlike the account routes' body helper. */
  function readSiteRequestBody(req: IncomingMessage, res: ServerResponse, maxBytes = MAX_SITE_REQUEST_BYTES): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> {
    return new Promise((resolve) => {
      let size = 0;
      const chunks: Buffer[] = [];
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        req.destroy();
        resolve({ ok: false, status: 408, error: 'The request body took too long to arrive.' });
      }, BODY_TIMEOUT_MS);
      const done = (value: { ok: true; value: unknown } | { ok: false; status: number; error: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          req.pause();
          res.setHeader('Connection', 'close');
          res.on('finish', () => req.destroy());
          done({ ok: false, status: 413, error: 'The request body is too large.' });
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          done({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch {
          done({ ok: false, status: 400, error: 'The request body must be JSON.' });
        }
      });
      req.on('error', () => done({ ok: false, status: 400, error: 'The request body could not be read.' }));
    });
  }

  /** The browser-equivalent body for an HTML form or a simple Ajax body. */
  function siteBody(body: unknown, enctype: string | undefined): { body?: Buffer; contentType?: string; error?: string } {
    if (body === undefined || body === null) return {};
    if (typeof body !== 'object' || Array.isArray(body)) return { error: 'The request body is malformed.' };
    const b = body as { kind?: unknown; fields?: unknown; text?: unknown; contentType?: unknown };
    if (b.kind === 'form') {
      if (!Array.isArray(b.fields) || b.fields.length > MAX_SITE_FIELDS) return { error: 'The form has too many fields.' };
      const fields: [string, string][] = [];
      let total = 0;
      for (const field of b.fields) {
        if (!field || typeof field !== 'object' || Array.isArray(field)) return { error: 'A form field is malformed.' };
        const { name, value } = field as { name?: unknown; value?: unknown };
        if (typeof name !== 'string' || typeof value !== 'string' || !name || name.length > MAX_FIELD_NAME_CHARS || value.length > MAX_FIELD_VALUE_CHARS || /[\r\n]/.test(name)) {
          return { error: 'A form field is invalid or too long.' };
        }
        total += Buffer.byteLength(name) + Buffer.byteLength(value);
        if (total > MAX_SITE_BODY_BYTES) return { error: 'The form is too large to submit.' };
        fields.push([name, value]);
      }
      const enc = (enctype ?? 'application/x-www-form-urlencoded').toLowerCase();
      if (enc === 'application/x-www-form-urlencoded') {
        return { body: Buffer.from(new URLSearchParams(fields).toString(), 'utf8'), contentType: 'application/x-www-form-urlencoded' };
      }
      if (enc === 'multipart/form-data') {
        const boundary = `----HyperSpace${randomBytes(18).toString('base64url')}`;
        const parts: string[] = [];
        for (const [name, value] of fields) {
          // Field names and values are data, but a name containing a quote would break the part.
          const safeName = name.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${safeName}"\r\n\r\n${value}\r\n`);
        }
        parts.push(`--${boundary}--\r\n`);
        const contentTypeOut = `multipart/form-data; boundary=${boundary}`;
        const bodyOut = Buffer.from(parts.join(''), 'utf8');
        if (bodyOut.length > MAX_SITE_BODY_BYTES * 2) return { error: 'The form is too large to submit.' };
        return { body: bodyOut, contentType: contentTypeOut };
      }
      if (enc === 'text/plain') {
        return { body: Buffer.from(fields.map(([name, value]) => `${name}=${value}`).join('\r\n'), 'utf8'), contentType: 'text/plain' };
      }
      return { error: 'That form encoding isn’t supported.' };
    }
    if (b.kind === 'text') {
      if (typeof b.text !== 'string' || Buffer.byteLength(b.text) > MAX_SITE_BODY_BYTES) return { error: 'The request body is too large.' };
      if (typeof b.contentType !== 'string' || !b.contentType.trim() || b.contentType.length > 200 || /[\r\n]/.test(b.contentType)) return { error: 'The request body’s type is invalid.' };
      return { body: Buffer.from(b.text, 'utf8'), contentType: b.contentType };
    }
    return { error: 'The request body is malformed.' };
  }

  /** Submits a site form or makes an Ajax request, without handing the site our origin or credentials. */
  async function siteRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!isSameOrigin(req)) {
      sendJson(res, 403, { error: 'Site requests are only accepted from this app.' }, { 'Cache-Control': 'no-store' });
      return;
    }
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      sendJson(res, 415, { error: 'Site requests are JSON.' }, { 'Cache-Control': 'no-store' });
      return;
    }
    const key = await proxyCaller(req, res);
    if (!key) return proxyRefusal(res, 401, 'Sign in to use the proxy');
    const parsed = await readSiteRequestBody(req, res);
    if (!parsed.ok) return sendJson(res, parsed.status, { error: parsed.error }, { 'Cache-Control': 'no-store' });
    const input = parsed.value;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return sendJson(res, 400, { error: 'The request is malformed.' }, { 'Cache-Control': 'no-store' });
    const r = input as {
      url?: unknown; method?: unknown; enctype?: unknown; body?: unknown; context?: unknown; pageUrl?: unknown; headers?: unknown; signal?: unknown;
    };
    if (typeof r.url !== 'string' || !r.url || r.url.length > MAX_SITE_URL_CHARS) return sendJson(res, 400, { error: 'The site address is missing or too long.' }, { 'Cache-Control': 'no-store' });
    let target: URL;
    try {
      target = new URL(r.url);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('scheme');
      if (target.username || target.password) throw new Error('credentials');
    } catch {
      return sendJson(res, 400, { error: 'Only http and https site addresses can be used.' }, { 'Cache-Control': 'no-store' });
    }
    const method = r.method === undefined ? 'GET' : r.method;
    if (method !== 'GET' && method !== 'POST') return sendJson(res, 400, { error: 'Only GET and POST site requests are supported.' }, { 'Cache-Control': 'no-store' });
    const requestContext = r.context === undefined ? 'form' : r.context;
    if (requestContext !== 'form' && requestContext !== 'ajax') return sendJson(res, 400, { error: 'The request context must be form or ajax.' }, { 'Cache-Control': 'no-store' });
    let pageUrl: string | undefined;
    if (r.pageUrl !== undefined) {
      if (typeof r.pageUrl !== 'string' || r.pageUrl.length > MAX_SITE_URL_CHARS) return sendJson(res, 400, { error: 'The page address is invalid.' }, { 'Cache-Control': 'no-store' });
      try {
        const p = new URL(r.pageUrl);
        if ((p.protocol !== 'http:' && p.protocol !== 'https:') || p.username || p.password) throw new Error('page');
        p.hash = '';
        pageUrl = p.href;
      } catch {
        return sendJson(res, 400, { error: 'The page address is invalid.' }, { 'Cache-Control': 'no-store' });
      }
    } else if (requestContext === 'form') {
      return sendJson(res, 400, { error: 'A form request needs the page it came from.' }, { 'Cache-Control': 'no-store' });
    }
    const enctype = r.enctype === undefined ? undefined : r.enctype;
    if (enctype !== undefined && typeof enctype !== 'string') return sendJson(res, 400, { error: 'The form encoding is invalid.' }, { 'Cache-Control': 'no-store' });
    const body = siteBody(r.body, enctype);
    if (body.error) return sendJson(res, 400, { error: body.error }, { 'Cache-Control': 'no-store' });
    if (method === 'GET' && body.body && body.body.length) return sendJson(res, 400, { error: 'A GET request cannot have a body.' }, { 'Cache-Control': 'no-store' });
    let headers: Record<string, string> | undefined;
    if (r.headers !== undefined) {
      if (!r.headers || typeof r.headers !== 'object' || Array.isArray(r.headers)) return sendJson(res, 400, { error: 'The request headers are malformed.' }, { 'Cache-Control': 'no-store' });
      headers = {};
      for (const [name, value] of Object.entries(r.headers as Record<string, unknown>)) {
        if (typeof value !== 'string' || /[\r\n]/.test(value)) return sendJson(res, 400, { error: 'A request header is invalid.' }, { 'Cache-Control': 'no-store' });
        headers[name] = value;
      }
    }
    // A form posted from a site page gets that page as Referer, and its origin for Origin, as a browser would.
    const referer = pageUrl;
    const originHeader = method === 'POST' && pageUrl ? new URL(pageUrl).origin : null;
    const token = jarToken(req);
    if (!token) return sendJson(res, 400, { error: 'This site request needs its session token. Reload the app and try again.' }, { 'Cache-Control': 'no-store' });
    const jarKeyForRequest = jarKey(token, key);
    let gone = false;
    res.on('close', () => { gone = true; });
    const admission = await throttle.admit(key, () => !gone);
    if (!admission.ok) {
      if (gone) return;
      return proxyRefusal(res, 429, admission.reason, { 'Retry-After': String(admission.retryAfterS), 'Cache-Control': 'no-store' });
    }
    let bytes = body.body?.length ?? 0;
    const controller = new AbortController();
    const abortOnClose = () => controller.abort();
    res.on('close', abortOnClose);
    try {
      const result = await jarLocks.locked(`${jarKeyForRequest}|${target.origin}`, () => siteFetch(target.href, {
        ...proxyOptions,
        jar: siteJar,
        jarKey: jarKeyForRequest,
        origin: pageUrl ? new URL(pageUrl).origin : target.origin,
        method,
        ...(body.body ? { body: body.body } : {}),
        ...(body.contentType ? { contentType: body.contentType } : {}),
        ...(headers ? { headers } : {}),
        ...(referer ? { referer } : {}),
        originHeader,
        maxBytes: requestContext === 'ajax' ? AJAX_MAX_BYTES : FORM_MAX_BYTES,
        maxRequestBytes: MAX_SITE_BODY_BYTES,
        timeoutMs: 15_000,
        deadlineMs: 60_000,
        signal: controller.signal,
      }));
      const contentType = result.contentType.toLowerCase();
      const textual = /^(text\/|application\/(?:json|[^;]+\+json|xml|[^;]+\+xml|javascript|x-www-form-urlencoded))/.test(contentType) || contentType.startsWith('application/json') || !contentType;
      if (!textual) {
        admission.release(bytes);
        res.off('close', abortOnClose);
        return sendJson(res, 415, { error: `The site answered with ${contentType.split(';')[0] || 'content we can’t show'}.` }, { 'Cache-Control': 'no-store' });
      }
      const charset = /charset=([^;]+)/i.exec(result.contentType)?.[1]?.trim().replace(/^["']|["']$/g, '').toLowerCase();
      let decoded: string;
      try {
        decoded = charset === 'iso-8859-1' || charset === 'latin1' || charset === 'windows-1252' ? result.body.toString('latin1') : new TextDecoder(charset || 'utf-8').decode(result.body);
      } catch {
        decoded = result.body.toString('utf8');
      }
      bytes += result.body.length;
      admission.release(bytes);
      res.off('close', abortOnClose);
      const personalized = result.cookieMetadata.usedCookies || result.cookieMetadata.receivedSetCookie;
      sendJson(res, 200, {
        status: result.status,
        ok: result.status >= 200 && result.status < 300,
        contentType: result.contentType,
        body: decoded,
        finalUrl: result.finalUrl,
        redirects: result.redirects,
        method: result.method,
        personalized,
      }, { 'Cache-Control': 'no-store', 'X-HyperSpace-Personalized': personalized ? '1' : '0' });
    } catch (err) {
      admission.release(bytes);
      res.off('close', abortOnClose);
      if (gone || (err instanceof ProxyError && err.status === 499)) { res.destroy(); return; }
      if (err instanceof ProxyError) return proxyRefusal(res, err.status, err.message, { 'Cache-Control': 'no-store' });
      throw err;
    }
  }

  /** The /api/ and page routes, by path. Null when there's no such route. */
  function route(pathname: string): ((req: IncomingMessage, res: ServerResponse) => Promise<void>) | null {
    switch (pathname) {
      case '/api/me':
        return me;
      case '/api/settings':
        return settings;
      case '/api/state':
        return state;
      case '/api/profile':
        return profile;
      case '/api/account':
        return account;
      case '/api/bookmarks':
        return bookmarks;
      case '/api/feed':
        return feed;
      case '/api/feeds':
        return (req, res) => feeds(req, res, null);
      case '/api/friends':
        return friendsList;
      case '/api/friends/invite':
        return invite;
      case PROXY_PATH:
        return fetchThrough;
      case SITE_REQUEST_PATH:
        return siteRequest;
      case CONFIRM_PATH:
        return confirm;
      case CONTACT_PATH:
        return contact;
    }
    let match = /^\/api\/feeds\/(\d{1,15})$/.exec(pathname);
    if (match) return (req, res) => feeds(req, res, Number(match![1]));
    match = /^\/api\/friends\/invites\/(\d{1,15})(\/accept)?$/.exec(pathname);
    if (match) return (req, res) => invitation(req, res, Number(match![1]), match![2] ? 'accept' : null);
    match = /^\/api\/friends\/(\d{1,15})(\/bookmarks)?$/.exec(pathname);
    if (match) return (req, res) => friend(req, res, Number(match![1]), match![2] ? 'bookmarks' : null);
    return null;
  }

  return {
    authRequired: !!accounts,
    ready,
    handle(req, res) {
      let pathname: string;
      try {
        ({ pathname } = new URL(req.url ?? '/', 'http://local.invalid'));
      } catch {
        // Such as `//`, which reads as a URL with no host. Thrown here, it would take the server down.
        plainReply(res, 400, 'Bad request');
        return true;
      }
      if (pathname === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
        res.end(ROBOTS);
        return true;
      }
      if (!pathname.startsWith('/api/') && !pathname.startsWith('/auth/') && pathname !== CONFIRM_PATH) return false;
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const failed = (err: unknown) => {
        console.error(`Server error on ${pathname}: ${err instanceof Error ? err.message : String(err)}`);
        if (res.headersSent) res.destroy();
        else sendJson(res, 500, { error: 'Server error' });
      };
      if (pathname.startsWith('/auth/')) {
        if (!accounts) {
          sendJson(res, 404, { error: 'Sign-in is not set up on this server' });
          return true;
        }
        accounts
          .then(({ auth }) => {
            if (!auth.handle(req, res)) sendJson(res, 404, { error: 'Not found' });
          })
          .catch(failed);
        return true;
      }
      const handler = route(pathname);
      if (!handler) {
        sendJson(res, 404, { error: 'Not found' });
        return true;
      }
      handler(req, res).catch(failed);
      return true;
    },
    async close() {
      timers.forEach((timer) => clearInterval(timer));
      if (!accounts) return;
      const found = await accounts.catch(() => null);
      // A store handed in belongs to whoever made it.
      if (found && !authOptions?.store) await found.store.close();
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
  const port = (name: string) => {
    const value = number(name);
    if (value !== undefined && (!Number.isInteger(value) || value > 65535)) throw new Error(`${name} should be a port number`);
    return value;
  };
  const flag = (name: string) => {
    const value = (env[name] ?? '').toLowerCase();
    if (value === '' || value === '0' || value === 'false') return false;
    if (value === '1' || value === 'true') return true;
    throw new Error(`${name} should be 1 or 0`);
  };
  /** Settings that come as a group: all of `required` if any of the group is given. */
  const group = (what: string, names: string[], required: string[]) => {
    if (!names.some((name) => env[name])) return false;
    const missing = required.filter((name) => !env[name]);
    if (missing.length) throw new Error(`${what} needs ${missing.join(' and ')} as well`);
    return true;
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

  const MYSQL = ['VRB_MYSQL_HOST', 'VRB_MYSQL_PORT', 'VRB_MYSQL_USER', 'VRB_MYSQL_PASSWORD', 'VRB_MYSQL_DATABASE', 'VRB_MYSQL_SSL', 'VRB_MYSQL_SSL_CA'];
  const mysqlPort = port('VRB_MYSQL_PORT');
  const mysql: MysqlConfig | undefined = group('MySQL', MYSQL, ['VRB_MYSQL_HOST', 'VRB_MYSQL_USER', 'VRB_MYSQL_DATABASE'])
    ? {
        host: env.VRB_MYSQL_HOST as string,
        user: env.VRB_MYSQL_USER as string,
        database: env.VRB_MYSQL_DATABASE as string,
        ...(env.VRB_MYSQL_PASSWORD ? { password: env.VRB_MYSQL_PASSWORD } : {}),
        ...(mysqlPort ? { port: mysqlPort } : {}),
        ...(flag('VRB_MYSQL_SSL') ? { ssl: true } : {}),
        ...(env.VRB_MYSQL_SSL_CA ? { sslCa: env.VRB_MYSQL_SSL_CA } : {}),
      }
    : undefined;
  if (mysql && given.length !== 3) throw new Error('MySQL holds accounts, which need sign-in with Google: set VRB_GOOGLE_CLIENT_ID, VRB_GOOGLE_CLIENT_SECRET and VRB_PUBLIC_URL as well');

  const SMTP = ['VRB_SMTP_HOST', 'VRB_SMTP_PORT', 'VRB_SMTP_SECURE', 'VRB_SMTP_USER', 'VRB_SMTP_PASSWORD', 'VRB_SMTP_FROM'];
  const smtpPort = port('VRB_SMTP_PORT');
  const smtp: SmtpOptions | undefined = group('Sending email by SMTP', SMTP, ['VRB_SMTP_HOST', 'VRB_SMTP_FROM'])
    ? {
        host: env.VRB_SMTP_HOST as string,
        from: env.VRB_SMTP_FROM as string,
        ...(smtpPort ? { port: smtpPort } : {}),
        ...(flag('VRB_SMTP_SECURE') ? { secure: true } : {}),
        ...(env.VRB_SMTP_USER ? { user: env.VRB_SMTP_USER, password: env.VRB_SMTP_PASSWORD ?? '' } : {}),
      }
    : undefined;
  if (smtp && env.VRB_SMTP_PASSWORD && !env.VRB_SMTP_USER) throw new Error('VRB_SMTP_PASSWORD needs VRB_SMTP_USER as well');
  let contactEmail: string | undefined;
  if (env.VRB_CONTACT_EMAIL) {
    contactEmail = normalizeEmail(env.VRB_CONTACT_EMAIL) ?? undefined;
    if (!contactEmail) throw new Error('VRB_CONTACT_EMAIL should be an email address');
  }

  return {
    proxy: { allowPrivate: env.VRB_ALLOW_PRIVATE === '1' },
    throttle,
    trustProxy,
    ...(smtp ? { mail: { smtp } } : {}),
    ...(contactEmail ? { contactEmail } : {}),
    ...(given.length === 3
      ? {
          auth: {
            clientId: google.clientId as string,
            clientSecret: google.clientSecret as string,
            publicUrl: google.publicUrl as string,
            allowedEmails: (env.VRB_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
            database: env.VRB_DATABASE || 'hyperspace.db',
            ...(mysql ? { mysql } : {}),
          },
        }
      : {}),
  };
}
