import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiOptionsFromEnv, createApi, type Api } from '../../server/api';
import { emailAllowed, idTokenClaims } from '../../server/auth';
import { SESSION_TTL_MS, Store } from '../../server/store';

describe('Store', () => {
  let now = 1_000_000;
  let store: Store;
  beforeEach(() => {
    now = 1_000_000;
    store = new Store(':memory:', () => now);
  });
  afterEach(() => store.close());

  it('makes an account on first sign-in and keeps it, by Google id, through a change of email', () => {
    const first = store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    const again = store.signedIn({ sub: 'g1', email: 'new@x.test', name: 'A B' });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ email: 'new@x.test', name: 'A B' });
    expect(store.signedIn({ sub: 'g2', email: 'a@x.test', name: 'Other' }).id).not.toBe(first.id);
  });

  it('knows a session by its token, and forgets it on sign-out', () => {
    const user = store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    const token = store.createSession(user.id);
    expect(store.sessionUser(token)?.id).toBe(user.id);
    expect(store.sessionUser(`${token}x`)).toBeNull();
    store.endSession(token);
    expect(store.sessionUser(token)).toBeNull();
  });

  it('ends a session nobody has used for a month, but keeps one in use going', () => {
    const user = store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    const used = store.createSession(user.id);
    const idle = store.createSession(user.id);
    for (let day = 0; day < 40; day++) {
      now += 24 * 60 * 60 * 1000;
      expect(store.sessionUser(used)).not.toBeNull();
    }
    expect(store.sessionUser(idle)).toBeNull();
    now += SESSION_TTL_MS + 1;
    expect(store.pruneSessions()).toBe(1);
  });

  it('keeps no token that could be used: only its hash', () => {
    const user = store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    const token = store.createSession(user.id);
    const db = (store as unknown as { db: { prepare(sql: string): { all(): { token_hash: string }[] } } }).db;
    const [row] = db.prepare('SELECT token_hash FROM sessions').all();
    expect(row.token_hash).not.toContain(token);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('has no list for a new account, then keeps the one saved, in order', () => {
    const user = store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    expect(store.bookmarks(user.id)).toBeNull();
    const list = [{ url: 'https://b.test/', title: 'B', custom: true }, { url: 'https://a.test/', title: 'A' }];
    store.setBookmarks(user.id, list);
    expect(store.bookmarks(user.id)).toEqual(list);
    store.setBookmarks(user.id, []);
    expect(store.bookmarks(user.id)).toEqual([]);
  });

  it('keeps each account\'s list to itself', () => {
    const [a, b] = [store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' }), store.signedIn({ sub: 'g2', email: 'b@x.test', name: 'B' })];
    store.setBookmarks(a.id, [{ url: 'https://a.test/', title: 'A' }]);
    expect(store.bookmarks(b.id)).toBeNull();
  });
});

describe('sign-in rules', () => {
  it('lets anyone in with no list, otherwise listed addresses and domains', () => {
    expect(emailAllowed('a@x.test', [])).toBe(true);
    expect(emailAllowed('A@X.test', ['a@x.test'])).toBe(true);
    expect(emailAllowed('b@team.test', ['@team.test'])).toBe(true);
    expect(emailAllowed('b@evilteam.test', ['@team.test'])).toBe(false);
    expect(emailAllowed('c@y.test', ['a@x.test', '@team.test'])).toBe(false);
  });
  it('reads an ID token\'s claims, and nothing from a malformed one', () => {
    expect(idTokenClaims(`h.${Buffer.from('{"sub":"1"}').toString('base64url')}.s`)).toEqual({ sub: '1' });
    expect(idTokenClaims('nonsense')).toBeNull();
    expect(idTokenClaims('h.!!!.s')).toBeNull();
  });
});

describe('settings from the environment', () => {
  it('leaves sign-in off without Google settings, as for local use', () => {
    expect(apiOptionsFromEnv({}).auth).toBeUndefined();
  });
  it('turns sign-in on with all three, and insists on all three', () => {
    const options = apiOptionsFromEnv({ VRB_GOOGLE_CLIENT_ID: 'id', VRB_GOOGLE_CLIENT_SECRET: 'secret', VRB_PUBLIC_URL: 'https://inn.test', VRB_ALLOWED_EMAILS: 'a@x.test, @team.test' });
    expect(options.auth).toMatchObject({ clientId: 'id', allowedEmails: ['a@x.test', '@team.test'], database: 'log-inn.db' });
    expect(() => apiOptionsFromEnv({ VRB_GOOGLE_CLIENT_ID: 'id' })).toThrow(/VRB_GOOGLE_CLIENT_SECRET and VRB_PUBLIC_URL/);
  });
  it('reads the proxy\'s limits, refusing nonsense', () => {
    expect(apiOptionsFromEnv({ VRB_PROXY_RATE: '3', VRB_PROXY_MB_PER_MIN: '60' }).throttle).toEqual({ rate: 3, byteRate: 1024 * 1024 });
    expect(() => apiOptionsFromEnv({ VRB_PROXY_RATE: 'fast' })).toThrow(/VRB_PROXY_RATE/);
  });
});

/** The app's routes on a real port, with a stand-in for Google's token endpoint. */
async function serve(api: Api) {
  const server = http.createServer((req, res) => {
    if (!api.handle(req, res)) res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    get: (path: string, headers: Record<string, string> = {}) => fetch(base + path, { headers, redirect: 'manual' }),
    send: (path: string, init: RequestInit) => fetch(base + path, { redirect: 'manual', ...init }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const CLIENT_ID = 'client-123';
const cookieOf = (response: Response, name: string) => response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0];

describe('signing in with Google', () => {
  let claims: Record<string, unknown>;
  let tokenRequests: URLSearchParams[];
  let api: Api;
  let app: Awaited<ReturnType<typeof serve>>;

  beforeEach(async () => {
    tokenRequests = [];
    claims = {};
    const fakeGoogle: typeof fetch = async (_url, init) => {
      const body = new URLSearchParams(String(init?.body));
      tokenRequests.push(body);
      const idToken = ['h', Buffer.from(JSON.stringify(claims)).toString('base64url'), 's'].join('.');
      return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
    };
    api = createApi({
      auth: { clientId: CLIENT_ID, clientSecret: 'shh', publicUrl: 'http://inn.test', database: ':memory:', tokenUrl: 'http://google.invalid/token', fetchFn: fakeGoogle, allowedEmails: [] },
    });
    app = await serve(api);
  });
  afterEach(async () => {
    await app.close();
    api.close();
  });

  /** Goes through the whole flow as Google would answer with these claims, returning the response to the callback. */
  async function signIn(overrides: Record<string, unknown> = {}, tamper?: (state: string) => string) {
    const start = await app.get('/auth/login');
    expect(start.status).toBe(302);
    const google = new URL(start.headers.get('location')!);
    const flow = cookieOf(start, 'vrb_signin')!;
    const nonce = google.searchParams.get('nonce')!;
    const state = google.searchParams.get('state')!;
    claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Date.now() / 1000 + 600, sub: 'google-1', email: 'ada@x.test', email_verified: true, name: 'Ada', nonce, ...overrides };
    return app.get(`/auth/callback?code=the-code&state=${tamper ? tamper(state) : state}`, { cookie: flow });
  }

  it('sends people to Google with state, nonce and PKCE', async () => {
    const start = await app.get('/auth/login');
    const google = new URL(start.headers.get('location')!);
    expect(google.origin).toBe('https://accounts.google.com');
    expect(google.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(google.searchParams.get('redirect_uri')).toBe('http://inn.test/auth/callback');
    expect(google.searchParams.get('scope')).toBe('openid email profile');
    expect(google.searchParams.get('code_challenge_method')).toBe('S256');
    for (const name of ['state', 'nonce', 'code_challenge']) expect(google.searchParams.get(name)!.length).toBeGreaterThan(30);
    expect(start.headers.getSetCookie()[0]).toMatch(/HttpOnly/);
  });

  it('signs them in, swapping the code with the secret and PKCE verifier, and remembers them', async () => {
    const back = await signIn();
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/');
    const [sent] = tokenRequests;
    expect(sent.get('code')).toBe('the-code');
    expect(sent.get('client_secret')).toBe('shh');
    expect(sent.get('code_verifier')!.length).toBeGreaterThan(30);
    const session = cookieOf(back, 'vrb_session')!;
    expect(back.headers.getSetCookie().find((c) => c.startsWith('vrb_session='))).toMatch(/HttpOnly.*|SameSite=Lax/);
    const me = await (await app.get('/api/me', { cookie: session })).json();
    expect(me).toEqual({ authRequired: true, user: { name: 'Ada', email: 'ada@x.test', picture: null } });
  });

  it.each([
    ['another app\'s token', { aud: 'someone-else' }],
    ['a token from someone other than Google', { iss: 'https://evil.test' }],
    ['an expired token', { exp: Date.now() / 1000 - 10 }],
    ['an unverified email', { email_verified: false }],
    ['a token from another sign-in', { nonce: 'replayed' }],
  ])('refuses %s', async (_what, overrides) => {
    const back = await signIn(overrides);
    expect(back.headers.get('location')).toBe('/?signin=failed');
    expect(cookieOf(back, 'vrb_session')).toBeUndefined();
  });

  it('refuses an answer that isn\'t to this browser\'s own sign-in', async () => {
    const back = await signIn({}, (state) => `${state}x`);
    expect(back.headers.get('location')).toBe('/?signin=failed');
    expect(tokenRequests).toHaveLength(0);
  });

  it('refuses a callback with no sign-in started at all', async () => {
    expect((await app.get('/auth/callback?code=c&state=s')).headers.get('location')).toBe('/?signin=failed');
  });

  it('says so when someone backs out on Google\'s page', async () => {
    expect((await app.get('/auth/callback?error=access_denied')).headers.get('location')).toBe('/?signin=cancelled');
  });

  it('signs out, but only from our own page', async () => {
    const session = cookieOf(await signIn(), 'vrb_session')!;
    const forged = await app.send('/auth/logout', { method: 'POST', headers: { cookie: session, 'sec-fetch-site': 'cross-site' } });
    expect(forged.status).toBe(403);
    expect((await (await app.get('/api/me', { cookie: session })).json()).user).not.toBeNull();
    const out = await app.send('/auth/logout', { method: 'POST', headers: { cookie: session, 'sec-fetch-site': 'same-origin' } });
    expect(out.status).toBe(204);
    expect((await (await app.get('/api/me', { cookie: session })).json()).user).toBeNull();
  });

  it('limits how often one address can start signing in', async () => {
    const answers = [];
    for (let i = 0; i < 22; i++) answers.push((await app.get('/auth/login')).headers.get('location'));
    expect(answers.slice(0, 20).every((a) => a?.startsWith('https://accounts.google.com'))).toBe(true);
    expect(answers[21]).toBe('/?signin=busy');
  });

  describe('with signed-in use only', () => {
    let session: string;
    beforeEach(async () => {
      session = cookieOf(await signIn(), 'vrb_session')!;
    });
    const same = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };

    it('keeps strangers and scripts off the proxy', async () => {
      const response = await app.get('/api/fetch?url=https://example.test/');
      expect(response.status).toBe(401);
      expect(response.headers.get('x-proxy-error')).toBe('1');
    });

    it('keeps the bookmark list to its owner', async () => {
      expect((await app.get('/api/bookmarks')).status).toBe(401);
      expect(await (await app.get('/api/bookmarks', { cookie: session })).json()).toEqual({ bookmarks: null });
      const list = [{ url: 'https://a.test/', title: 'A' }];
      const saved = await app.send('/api/bookmarks', { method: 'PUT', headers: { ...same, cookie: session }, body: JSON.stringify({ bookmarks: list }) });
      expect(saved.status).toBe(200);
      expect(await (await app.get('/api/bookmarks', { cookie: session })).json()).toEqual({ bookmarks: list });
    });

    it('cleans what\'s saved, dropping anything that isn\'t a web address', async () => {
      const body = JSON.stringify({ bookmarks: ['https://ok.test/', 'javascript:alert(1)', { url: 'file:///etc/passwd' }] });
      const saved = await app.send('/api/bookmarks', { method: 'PUT', headers: { ...same, cookie: session }, body });
      expect((await saved.json()).bookmarks).toEqual([{ url: 'https://ok.test/', title: 'ok.test' }]);
    });

    it.each([
      ['from another site', { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' }, 403],
      ['as a form rather than JSON', { 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' }, 415],
    ])('refuses a save %s', async (_what, headers, status) => {
      const response = await app.send('/api/bookmarks', { method: 'PUT', headers: { ...headers, cookie: session }, body: JSON.stringify({ bookmarks: [] }) });
      expect(response.status).toBe(status);
    });

    it('refuses a list too long or too big', async () => {
      const many = Array.from({ length: 501 }, (_, i) => `https://s${i}.test/`);
      expect((await app.send('/api/bookmarks', { method: 'PUT', headers: { ...same, cookie: session }, body: JSON.stringify({ bookmarks: many }) })).status).toBe(413);
      const huge = JSON.stringify({ bookmarks: [{ url: 'https://a.test/', title: 'x'.repeat(300_000) }] });
      expect((await app.send('/api/bookmarks', { method: 'PUT', headers: { ...same, cookie: session }, body: huge })).status).toBe(413);
    });
  });
});

describe('without sign-in set up', () => {
  let api: Api;
  let app: Awaited<ReturnType<typeof serve>>;
  beforeEach(async () => {
    api = createApi({ throttle: { rate: 1, burst: 2, maxWaitMs: 0 } });
    app = await serve(api);
  });
  afterEach(async () => {
    await app.close();
    api.close();
  });

  it('says no one has to sign in, and has no accounts', async () => {
    expect(await (await app.get('/api/me')).json()).toEqual({ authRequired: false, user: null });
    expect((await app.get('/api/bookmarks')).status).toBe(404);
    expect((await app.get('/auth/login')).status).toBe(404);
  });

  it('still throttles the proxy, by address, saying when to come back', async () => {
    // Refused upstream as a private address, but each still counts against the allowance.
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      const response = await app.get('/api/fetch?url=http://127.0.0.1/');
      statuses.push(response.status);
      if (response.status === 429) expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
    }
    expect(statuses).toEqual([403, 403, 429]);
  });

  it('asks crawlers to keep out, and keeps its routes out of search results', async () => {
    expect(await (await app.get('/robots.txt')).text()).toBe('User-agent: *\nDisallow: /\n');
    expect((await app.get('/api/me')).headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });
});
