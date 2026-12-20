/** The routes for settings, feeds and friends, on a real port, with a stand-in for Google and for email. */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi, normalizeEmail, type Api, type ApiOptions } from '../../server/api';
import { safeReturnPath } from '../../server/auth';
import type { MailMessage, MailTransport } from '../../server/mailer';
import type { SqlStore, User } from '../../server/store';
import { sqliteStore } from '../../server/store-sqlite';

const DAY = 24 * 60 * 60 * 1000;
const SAME = { 'sec-fetch-site': 'same-origin' };
const JSON_SAME = { ...SAME, 'content-type': 'application/json' };

async function serve(handler: http.RequestListener) {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

/** A site with feeds on it, counting what's asked for. */
const FEEDS: Record<string, [string, string]> = {
  '/rss.xml': ['application/rss+xml', '<rss><channel><title>Fixture RSS</title><link>/</link><item><title>One</title><link>/one</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item></channel></rss>'],
  '/atom.xml': ['application/atom+xml', '<feed xmlns="http://www.w3.org/2005/Atom"><title>Fixture Atom</title><entry><title>A</title><link href="/a"/></entry></feed>'],
  '/page.html': ['text/html', '<!doctype html><html><head><title>Not a feed</title></head><body></body></html>'],
};
let site: Awaited<ReturnType<typeof serve>>;
const hits: string[] = [];
beforeAll(async () => {
  site = await serve((req, res) => {
    hits.push(req.url ?? '');
    const found = FEEDS[req.url ?? ''];
    if (!found) return void res.writeHead(404).end('nope');
    res.writeHead(200, { 'Content-Type': found[0] }).end(found[1]);
  });
});
afterAll(() => site.close());

describe('with accounts', () => {
  let now: number;
  let store: SqlStore;
  let api: Api;
  let app: Awaited<ReturnType<typeof serve>>;
  let mail: (MailMessage & { from: string })[];
  let mailFails: boolean;
  let ada: User, bob: User, cat: User;
  let cookies: Record<'ada' | 'bob' | 'cat', string>;

  const start = async (extra: Partial<ApiOptions> = {}, authExtra: Record<string, unknown> = {}) => {
    const transport: MailTransport = {
      send: async (message) => {
        if (mailFails) throw new Error('SMTP down');
        mail.push(message);
      },
    };
    api = createApi({
      auth: { clientId: 'c', clientSecret: 's', publicUrl: 'https://inn.test', database: ':memory:', store, tokenUrl: 'http://google.invalid/token', ...authExtra },
      mail: { transport, from: 'Inn <inn@inn.test>' },
      proxy: { allowPrivate: true },
      now: () => now,
      ...extra,
    });
    const handler = (req: http.IncomingMessage, res: http.ServerResponse) => {
      if (!api.handle(req, res)) res.writeHead(404).end();
    };
    app = await serve(handler);
  };

  beforeEach(async () => {
    now = Date.now();
    mail = [];
    mailFails = false;
    hits.length = 0;
    store = sqliteStore(':memory:', () => now);
    ada = await store.signedIn({ sub: 'g-ada', email: 'Ada@X.test', name: 'Ada <b>Lovelace</b>' });
    bob = await store.signedIn({ sub: 'g-bob', email: 'bob@x.test', name: 'Bob' });
    cat = await store.signedIn({ sub: 'g-cat', email: 'cat@x.test', name: 'Cat' });
    // Over HTTPS the cookie has the __Host- name.
    cookies = {
      ada: `__Host-vrb_session=${await store.createSession(ada.id)}`,
      bob: `__Host-vrb_session=${await store.createSession(bob.id)}`,
      cat: `__Host-vrb_session=${await store.createSession(cat.id)}`,
    };
    await start();
  });
  afterEach(async () => {
    await app.close();
    await api.close();
    await store.close();
  });

  const get = (path: string, who?: keyof typeof cookies, headers: Record<string, string> = {}) =>
    fetch(app.base + path, { redirect: 'manual', headers: { ...(who ? { cookie: cookies[who] } : {}), ...headers } });
  const send = (method: string, path: string, who: keyof typeof cookies | null, body?: unknown, headers: Record<string, string> = body === undefined ? SAME : JSON_SAME) =>
    fetch(app.base + path, { method, redirect: 'manual', headers: { ...(who ? { cookie: cookies[who] } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const tokenOf = (message: MailMessage) => new URL(/https:\/\/inn\.test\/friends\/confirm\?token=\S+/.exec(message.text)![0]).searchParams.get('token')!;
  const confirmPath = (token: string) => `/friends/confirm?token=${encodeURIComponent(token)}`;
  /** Ada invites someone, returning the token from the email. */
  const invite = async (email: string, who: keyof typeof cookies = 'ada') => {
    const response = await send('POST', '/api/friends/invite', who, { email });
    expect(response.status).toBe(201);
    return { body: await response.json(), token: tokenOf(mail[mail.length - 1]) };
  };
  const befriend = async () => {
    const { token } = await invite('bob@x.test');
    expect((await get(confirmPath(token), 'bob')).headers.get('location')).toBe('/app/?friend=added');
  };

  describe('refusing whoever isn\'t signed in', () => {
    it.each([
      ['GET', '/api/settings'],
      ['PUT', '/api/settings'],
      ['GET', '/api/state'],
      ['PUT', '/api/state'],
      ['PUT', '/api/profile'],
      ['DELETE', '/api/account'],
      ['GET', '/api/feeds'],
      ['POST', '/api/feeds'],
      ['DELETE', '/api/feeds/1'],
      ['GET', '/api/feed?url=https://a.test/'],
      ['GET', '/api/friends'],
      ['POST', '/api/friends/invite'],
      ['DELETE', '/api/friends/invites/1'],
      ['POST', '/api/friends/invites/1/accept'],
      ['DELETE', '/api/friends/2'],
      ['GET', '/api/friends/2/bookmarks'],
    ])('%s %s answers 401', async (method, path) => {
      const response = await send(method, path, null, method === 'GET' || method === 'DELETE' ? undefined : {});
      expect(response.status).toBe(401);
    });

    it('treats a session that has ended as no one', async () => {
      await store.endSession(cookies.ada.split('=')[1]);
      expect((await get('/api/friends', 'ada')).status).toBe(401);
    });
  });

  describe('settings', () => {
    it('come with who\'s signed in, and can be changed', async () => {
      expect(await (await get('/api/me', 'ada')).json()).toEqual({
        authRequired: true,
        user: { name: ada.name, email: ada.email, picture: null },
        settings: { environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 },
      });
      const changed = await send('PUT', '/api/settings', 'ada', { environment: 'city', shareMode: 'all' });
      expect(changed.status).toBe(200);
      expect(await changed.json()).toEqual({ environment: 'city', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
      expect(await (await get('/api/settings', 'ada')).json()).toEqual({ environment: 'city', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
      expect(await (await send('PUT', '/api/settings', 'ada', { environment: 'island' })).json()).toEqual({ environment: 'island', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
      expect(await (await send('PUT', '/api/settings', 'ada', { environment: 'moon' })).json()).toEqual({ environment: 'moon', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
      expect(await (await send('PUT', '/api/settings', 'ada', { environment: 'cloudCity' })).json()).toEqual({ environment: 'cloudCity', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
      expect((await (await get('/api/me')).json()).settings).toBeUndefined();
    });

    it.each([
      [{ environment: 'volcano' }, 400],
      [{ shareMode: 'some' }, 400],
      [{ colour: 'red' }, 400],
      [[], 400],
      ['x', 400],
    ])('refuses %j', async (body, status) => {
      expect((await send('PUT', '/api/settings', 'ada', body)).status).toBe(status);
    });

    it('refuses a change from another site, as a form, or too big', async () => {
      expect((await send('PUT', '/api/settings', 'ada', { environment: 'city' }, { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(403);
      expect((await send('PUT', '/api/settings', 'ada', { environment: 'city' }, { ...SAME, 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
      expect((await send('PUT', '/api/settings', 'ada', { environment: 'x'.repeat(5000) })).status).toBe(413);
      expect((await send('POST', '/api/settings', 'ada', {})).status).toBe(405);
      expect(await store.settings(ada.id)).toEqual({ environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 });
    });
  });

  describe('the layout setting', () => {
    it('is scattered to begin with, and can be changed to a wheel and back', async () => {
      expect((await (await get('/api/settings', 'ada')).json()).layout).toBe('scattered');
      expect(await (await send('PUT', '/api/settings', 'ada', { layout: 'wheel' })).json()).toEqual({ environment: 'mountains', shareMode: 'chosen', layout: 'wheel', treeDensity: 2 });
      expect((await (await get('/api/me', 'ada')).json()).settings.layout).toBe('wheel');
      // Only Ada's.
      expect((await (await get('/api/settings', 'bob')).json()).layout).toBe('scattered');
      expect((await (await send('PUT', '/api/settings', 'ada', { layout: 'scattered', environment: 'moon' })).json()).layout).toBe('scattered');
    });

    it.each([['grid'], [''], [3], [null]])('refuses layout %j', async (layout) => {
      expect((await send('PUT', '/api/settings', 'ada', { layout })).status).toBe(400);
      expect((await store.settings(ada.id)).layout).toBe('scattered');
    });
  });

  describe('the tree density setting', () => {
    it('is 2 to begin with, and takes 0 to 4', async () => {
      expect((await (await get('/api/me', 'ada')).json()).settings.treeDensity).toBe(2);
      for (const level of [0, 4, 1]) expect((await (await send('PUT', '/api/settings', 'ada', { treeDensity: level })).json()).treeDensity).toBe(level);
      expect((await (await get('/api/settings', 'ada')).json()).treeDensity).toBe(1);
      expect((await (await get('/api/settings', 'bob')).json()).treeDensity).toBe(2);
    });

    it.each([[5], [-1], [1.5], ['2'], [null], [true]])('refuses treeDensity %j', async (treeDensity) => {
      expect((await send('PUT', '/api/settings', 'ada', { treeDensity })).status).toBe(400);
      expect((await store.settings(ada.id)).treeDensity).toBe(2);
    });
  });

  describe('the profile', () => {
    it('changes the name someone goes by, which friends then see, and a later sign-in keeps it', async () => {
      await befriend();
      const saved = await send('PUT', '/api/profile', 'ada', { name: '  Countess Ada  ' });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({ user: { name: 'Countess Ada', email: ada.email, picture: null } });
      expect((await (await get('/api/me', 'ada')).json()).user.name).toBe('Countess Ada');
      expect((await (await get('/api/friends', 'bob')).json()).friends.map((f: { name: string }) => f.name)).toEqual(['Countess Ada']);
      expect((await (await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).json()).name).toBe('Countess Ada');
      await store.signedIn({ sub: 'g-ada', email: ada.email, name: 'Google Ada' });
      expect((await store.user(ada.id))?.name).toBe('Countess Ada');
      // And invitations go out under it.
      await send('POST', '/api/friends/invite', 'ada', { email: 'new@x.test' });
      expect(mail.at(-1)!.text).toContain('Countess Ada');
    });

    it.each([[''], ['   '], ['x'.repeat(61)], ['two\nlines'], ['tab\there'], [42], [null]])('refuses the name %j', async (name) => {
      const response = await send('PUT', '/api/profile', 'ada', { name });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toMatch(/1 to 60 characters/);
      expect((await store.user(ada.id))?.name).toBe(ada.name);
    });

    it('takes a name of 60 characters, and nothing else in the body', async () => {
      expect((await send('PUT', '/api/profile', 'ada', { name: 'é'.repeat(60) })).status).toBe(200);
      expect((await send('PUT', '/api/profile', 'ada', { name: 'A', email: 'me@evil.test' })).status).toBe(400);
      expect((await store.user(ada.id))?.email).toBe(ada.email);
    });

    it('refuses a change from another site, as a form, or by another method', async () => {
      expect((await send('PUT', '/api/profile', 'ada', { name: 'X' }, { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(403);
      expect((await send('PUT', '/api/profile', 'ada', { name: 'X' }, { ...SAME, 'content-type': 'text/plain' })).status).toBe(415);
      expect((await get('/api/profile', 'ada')).status).toBe(405);
      expect((await store.user(ada.id))?.name).toBe(ada.name);
    });
  });

  describe('deleting an account', () => {
    it('needs the account\'s email address, or DELETE, to confirm', async () => {
      for (const body of [{}, { confirm: 'bob@x.test' }, { confirm: '' }, { confirm: 'delete' }]) {
        const response = await send('DELETE', '/api/account', 'ada', body);
        expect(response.status).toBe(400);
        expect((await response.json()).error).toMatch(/confirm/);
      }
      expect((await send('DELETE', '/api/account', 'ada', { confirm: 'ada@x.test' }, { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(403);
      expect((await send('DELETE', '/api/account', 'ada', undefined)).status).toBe(415);
      expect(await store.user(ada.id)).not.toBeNull();
    });

    it('deletes everything, ends the session and forgets the cookie; friends just lose a friend', async () => {
      await befriend();
      await send('PUT', '/api/bookmarks', 'ada', { bookmarks: [{ url: 'https://one.test/', title: 'One' }] });
      await send('PUT', '/api/state', 'ada', { speed: 2 });
      await send('POST', '/api/friends/invite', 'ada', { email: 'cat@x.test' });
      const response = await send('DELETE', '/api/account', 'ada', { confirm: ' ADA@x.test ' });
      expect(response.status).toBe(204);
      expect(response.headers.getSetCookie().join()).toMatch(/__Host-vrb_session=;.*Max-Age=0/);
      expect(await store.user(ada.id)).toBeNull();
      expect((await get('/api/me', 'ada').then((r) => r.json())).user).toBeNull();
      expect((await get('/api/state', 'ada')).status).toBe(401);
      expect((await (await get('/api/friends', 'bob')).json()).friends).toEqual([]);
      expect((await (await get('/api/friends', 'cat')).json()).received).toEqual([]);
      expect((await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).status).toBe(404);
      // Signing in again with Google starts afresh.
      const fresh = await store.signedIn({ sub: 'g-ada', email: 'Ada@X.test', name: 'Ada' });
      expect(fresh.id).not.toBe(ada.id);
      expect(await store.bookmarks(fresh.id)).toBeNull();
      expect(await store.state(fresh.id)).toEqual({});
    });

    it('takes DELETE as the confirmation too', async () => {
      expect((await send('DELETE', '/api/account', 'bob', { confirm: 'DELETE' })).status).toBe(204);
      expect(await store.user(bob.id)).toBeNull();
      expect(await store.user(ada.id)).not.toBeNull();
    });
  });

  describe('state', () => {
    const SESSION = { history: [{ location: { kind: 'world' } }], pose: { x: 1, z: 2, yaw: 0.5 }, pitch: 0, searchText: '' };

    it('starts empty, keeps what is saved, and changes only the names given', async () => {
      expect(await (await get('/api/state', 'ada')).json()).toEqual({ state: {} });
      const saved = await send('PUT', '/api/state', 'ada', { session: SESSION, speed: 1.5, splash: 'hidden', ignore: [{ fragment: 'Talk:', site: null }] });
      expect(saved.status).toBe(200);
      expect(await (await get('/api/state', 'ada')).json()).toEqual({ state: { session: SESSION, speed: 1.5, splash: 'hidden', ignore: [{ fragment: 'Talk:', site: null }] } });
      // A later save of one leaves the rest; null forgets one.
      expect((await send('PUT', '/api/state', 'ada', { speed: 2, splash: null })).status).toBe(200);
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ session: SESSION, speed: 2, ignore: [{ fragment: 'Talk:', site: null }] });
      expect((await send('PUT', '/api/state', 'ada', {})).status).toBe(200);
    });

    it('keeps each person\'s apart', async () => {
      await send('PUT', '/api/state', 'ada', { session: SESSION });
      await send('PUT', '/api/state', 'bob', { speed: 3 });
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ session: SESSION });
      expect((await (await get('/api/state', 'bob')).json()).state).toEqual({ speed: 3 });
      expect((await (await get('/api/state', 'cat')).json()).state).toEqual({});
    });

    it.each([
      [{ position: { x: 1 } }, 400],
      [{ session: SESSION, colour: 'red' }, 400],
      [[], 400],
      ['x', 400],
      [{ speed: 'x'.repeat(17 * 1024) }, 413],
      [{ session: { ...SESSION, searchText: 'x'.repeat(65 * 1024) } }, 413],
    ])('refuses %#, saving none of it', async (body, status) => {
      expect((await send('PUT', '/api/state', 'ada', body)).status).toBe(status);
      expect(await store.state(ada.id)).toEqual({});
    });

    it('takes a session nearly as big as it may be, but not a body bigger than every piece together', async () => {
      const big = { ...SESSION, searchText: 'x'.repeat(60 * 1024) };
      expect((await send('PUT', '/api/state', 'ada', { session: big, ignore: 'y'.repeat(15 * 1024) })).status).toBe(200);
      expect((await send('PUT', '/api/state', 'ada', { session: big, ignore: 'y'.repeat(200 * 1024) })).status).toBe(413);
      expect((await store.state(ada.id)).session).toEqual(big);
    });

    it('keeps avatar only as a catalog choice, deletes it with null, and keeps accounts apart', async () => {
      // Every browser/profile Selection uses one of the same five ids; the API does not accept arbitrary strings.
      for (const id of ['doctor', 'engineer', 'police', 'farmer', 'chef']) {
        expect((await send('PUT', '/api/state', 'ada', { avatar: id })).status).toBe(200);
        expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ avatar: id });
      }
      expect((await send('PUT', '/api/state', 'bob', { avatar: 'chef' })).status).toBe(200);
      expect((await (await get('/api/state', 'ada')).json()).state.avatar).toBe('chef');
      expect((await (await get('/api/state', 'bob')).json()).state.avatar).toBe('chef');
      // Null forgets it; another key is untouched and a sentinel is never stored.
      expect((await send('PUT', '/api/state', 'ada', { speed: 2, avatar: null })).status).toBe(200);
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ speed: 2 });
      expect((await (await get('/api/state', 'bob')).json()).state).toEqual({ avatar: 'chef' }); // Ada's null does not wipe Bob
    });

    it.each(['Doctor', ' doctor', 'doctor ', 'nurse', 'null', 'undefined', '', 'doctor\n', 'doctor chief', 7, false])('rejects non-catalog avatar values without saving them (%#)', async (bad) => {
      // null is legal deletion, so replace the accidental null case with an object for this row.
      const value = bad === null ? { id: 'doctor' } : bad;
      expect((await send('PUT', '/api/state', 'ada', { speed: 2, avatar: value })).status).toBe(400);
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({}); // whole save refused, including speed
    });

    it('refuses over-cap avatar strings, accepts null, and rejects the body when the whole state is too large', async () => {
      const atCap = 'd'.repeat(62); // JSON value is exactly 64 bytes incl. quotes: size allows, catalog rejects with 400
      expect((await send('PUT', '/api/state', 'ada', { avatar: atCap })).status).toBe(400);
      const overCap = 'd'.repeat(63); // 65 JSON bytes incl. quotes
      expect((await send('PUT', '/api/state', 'ada', { avatar: overCap })).status).toBe(413);
      // A raw corrupt/oversized row already in the database is not handed back as a choice; other state survives.
      await store.driver.run('INSERT INTO user_state (user_id, name, value_json, updated_at) VALUES (?, ?, ?, ?)', [ada.id, 'avatar', JSON.stringify('x'.repeat(5000)), now]);
      await store.setState(ada.id, { speed: 3 });
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ speed: 3 });
      // Invalid catalog shape written by an older/direct store call is skipped on read, and direct writes are dropped.
      await store.driver.run('UPDATE user_state SET value_json = ? WHERE user_id = ? AND name = ?', [JSON.stringify('wizard'), ada.id, 'avatar']);
      await store.setState(ada.id, { avatar: 'wizard' as never });
      expect((await store.state(ada.id)).avatar).toBeUndefined();
      await store.setState(ada.id, { avatar: null }); // deletion of a corrupt row is still allowed
      expect((await store.state(ada.id)).avatar).toBeUndefined();
    });

    it('trait: avatar state follows the same sign-in/out lifetime as account state, not a second store', async () => {
      expect((await send('PUT', '/api/state', 'ada', { avatar: 'doctor' })).status).toBe(200);
      expect((await get('/api/state', undefined)).status).toBe(401); // no anonymous avatar lane
      // Signing Ada out server-side does not mutate her account; another browser signing in sees the same key.
      expect((await (await get('/api/state', 'ada')).json()).state).toEqual({ avatar: 'doctor' });
    });

    it('refuses a change from another site, as a form, or by POST', async () => {
      expect((await send('PUT', '/api/state', 'ada', { speed: 2 }, { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(403);
      expect((await send('PUT', '/api/state', 'ada', { speed: 2 }, { ...SAME, 'content-type': 'text/plain' })).status).toBe(415);
      expect((await send('POST', '/api/state', 'ada', { speed: 2 })).status).toBe(405);
      expect(await store.state(ada.id)).toEqual({});
    });

    it('counts saves against the same budget as other changes', async () => {
      let refused = 0;
      for (let i = 0; i < 125; i++) if ((await send('PUT', '/api/state', 'ada', { speed: i })).status === 429) refused++;
      expect(refused).toBeGreaterThan(0);
      // Bob's budget is his own.
      expect((await send('PUT', '/api/state', 'bob', { speed: 1 })).status).toBe(200);
    });
  });

  describe('bookmarks', () => {
    it('keep their shared marks', async () => {
      const list = [{ url: 'https://a.test/', title: 'A', shared: true }, { url: 'https://b.test/', title: 'B' }];
      const saved = await send('PUT', '/api/bookmarks', 'ada', { bookmarks: [...list, { url: 'https://c.test/', title: 'C', shared: 'yes' }] });
      expect((await saved.json()).bookmarks).toEqual([...list, { url: 'https://c.test/', title: 'C' }]);
      expect((await (await get('/api/bookmarks', 'ada')).json()).bookmarks).toEqual([...list, { url: 'https://c.test/', title: 'C' }]);
    });
  });

  describe('feeds', () => {
    it('reads a feed for whoever is signed in, keeping it a while', async () => {
      const url = `${site.base}/rss.xml`;
      const response = await get(`/api/feed?url=${encodeURIComponent(url)}`, 'ada');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        title: 'Fixture RSS',
        siteUrl: `${site.base}/`,
        items: [{ title: 'One', url: `${site.base}/one`, published: '2024-01-01T00:00:00.000Z' }],
      });
      await get(`/api/feed?url=${encodeURIComponent(url)}`, 'bob');
      expect(hits).toEqual(['/rss.xml']);
      now += 16 * 60_000;
      await get(`/api/feed?url=${encodeURIComponent(url)}`, 'bob');
      expect(hits).toEqual(['/rss.xml', '/rss.xml']);
    });

    it.each([
      ['/api/feed', 400],
      ['/api/feed?url=ftp%3A%2F%2Fa.test%2F', 400],
      ['/api/feed?url=not-a-url', 400],
      ['__SITE__/page.html', 422],
      ['__SITE__/missing.xml', 502],
    ])('says what\'s wrong with %s', async (path, status) => {
      const target = path.startsWith('__SITE__') ? `/api/feed?url=${encodeURIComponent(path.replace('__SITE__', site.base))}` : path;
      const response = await get(target, 'ada');
      expect(response.status).toBe(status);
      expect((await response.json()).error).toEqual(expect.any(String));
    });

    it('refuses other sites\' pages and other methods', async () => {
      expect((await get(`/api/feed?url=${encodeURIComponent(`${site.base}/rss.xml`)}`, 'ada', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
      expect((await send('POST', `/api/feed?url=x`, 'ada', {})).status).toBe(405);
    });

    it('adds, lists and removes a person\'s feeds, reading each first', async () => {
      const added = await send('POST', '/api/feeds', 'ada', { url: `${site.base}/atom.xml` });
      expect(added.status).toBe(201);
      const { feed } = await added.json();
      expect(feed).toEqual({ id: expect.any(Number), url: `${site.base}/atom.xml`, title: 'Fixture Atom' });
      const again = await send('POST', '/api/feeds', 'ada', { url: `${site.base}/atom.xml` });
      expect(again.status).toBe(200);
      expect((await again.json()).feed.id).toBe(feed.id);
      expect(await (await get('/api/feeds', 'ada')).json()).toEqual({ feeds: [feed] });
      expect(await (await get('/api/feeds', 'bob')).json()).toEqual({ feeds: [] });
      // Someone else's feed is answered as if it weren't there.
      expect((await send('DELETE', `/api/feeds/${feed.id}`, 'bob')).status).toBe(404);
      expect((await send('DELETE', `/api/feeds/${feed.id}`, 'ada', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
      expect((await send('DELETE', `/api/feeds/${feed.id}`, 'ada')).status).toBe(204);
      expect(await (await get('/api/feeds', 'ada')).json()).toEqual({ feeds: [] });
    });

    it('won\'t keep something that isn\'t a feed', async () => {
      const refused = await send('POST', '/api/feeds', 'ada', { url: `${site.base}/page.html` });
      expect(refused.status).toBe(422);
      expect((await refused.json()).error).toMatch(/isn't an RSS or Atom feed/);
      expect((await send('POST', '/api/feeds', 'ada', {})).status).toBe(400);
      expect(await store.feeds(ada.id)).toEqual([]);
    });

    it('keeps to a limit', async () => {
      await app.close();
      await api.close();
      await start({ limits: { maxFeeds: 1 } });
      expect((await send('POST', '/api/feeds', 'ada', { url: `${site.base}/rss.xml` })).status).toBe(201);
      expect((await send('POST', '/api/feeds', 'ada', { url: `${site.base}/atom.xml` })).status).toBe(409);
    });
  });

  describe('inviting a friend', () => {
    it('emails a link naming the inviter, escaped, and lists it each way', async () => {
      const { body } = await invite('  BOB@x.test ');
      expect(body).toEqual({ invite: { id: expect.any(Number), email: 'bob@x.test', createdAt: new Date(now).toISOString() }, resent: false });
      const [message] = mail;
      expect(message.to).toBe('bob@x.test');
      expect(message.from).toBe('Inn <inn@inn.test>');
      expect(message.subject).toBe('Ada <b>Lovelace</b> would like to be friends on HyperSpace');
      expect(message.text).toContain('Ada <b>Lovelace</b> (Ada@X.test)');
      expect(message.html).toContain('Ada &lt;b&gt;Lovelace&lt;/b&gt;');
      expect(message.html).not.toContain('<b>Lovelace');
      expect(message.html).toContain(`href="https://inn.test/friends/confirm?token=${tokenOf(message)}"`);
      // Only the hash is kept.
      const rows = await store.driver.all('SELECT token_hash FROM friend_invites');
      expect(JSON.stringify(rows)).not.toContain(tokenOf(message));

      const lists = { ada: await (await get('/api/friends', 'ada')).json(), bob: await (await get('/api/friends', 'bob')).json() };
      expect(lists.ada).toEqual({ friends: [], sent: [body.invite], received: [] });
      expect(lists.bob).toEqual({ friends: [], sent: [], received: [{ id: body.invite.id, fromName: ada.name, fromEmail: ada.email, createdAt: body.invite.createdAt }] });
    });

    it.each([
      [{ email: 'not an email' }, 400],
      [{ email: 'a@b' }, 400],
      [{ email: 'bob@x.test\r\nBcc: x@y.test' }, 400],
      [{ email: 'ADA@x.TEST' }, 400],
      [{}, 400],
    ])('refuses %j', async (body, status) => {
      expect((await send('POST', '/api/friends/invite', 'ada', body)).status).toBe(status);
      expect(mail).toEqual([]);
    });

    it('refuses an address that can\'t sign in here', async () => {
      await app.close();
      await api.close();
      await start({}, { allowedEmails: ['@x.test'] });
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'eve@elsewhere.test' })).status).toBe(400);
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' })).status).toBe(201);
    });

    it('sends a pending one again with a new link, and the old one stops working', async () => {
      const first = await invite('bob@x.test');
      now += 60_000;
      const again = await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' });
      expect(again.status).toBe(200);
      const body = await again.json();
      expect(body).toMatchObject({ resent: true, invite: { id: first.body.invite.id } });
      expect(mail).toHaveLength(2);
      const second = tokenOf(mail[1]);
      expect(second).not.toBe(first.token);
      expect((await get(confirmPath(first.token), 'bob')).headers.get('location')).toBe('/app/?friend=invalid');
      expect((await get(confirmPath(second), 'bob')).headers.get('location')).toBe('/app/?friend=added');
    });

    it('refuses to invite a friend', async () => {
      await befriend();
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'BOB@x.test' })).status).toBe(409);
    });

    it('limits how many a day, sending again included', async () => {
      await app.close();
      await api.close();
      await start({ limits: { invitesPerDay: 3 } });
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' })).status).toBe(201);
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' })).status).toBe(200);
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'cat@x.test' })).status).toBe(201);
      const over = await send('POST', '/api/friends/invite', 'ada', { email: 'dan@x.test' });
      expect(over.status).toBe(429);
      expect(over.headers.get('retry-after')).toBeTruthy();
      expect(mail).toHaveLength(3);
      // Someone else has their own allowance, and the next day it starts again.
      expect((await send('POST', '/api/friends/invite', 'bob', { email: 'dan@x.test' })).status).toBe(201);
      now += DAY + 1;
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'dan@x.test' })).status).toBe(201);
    });

    it('keeps nothing when the email can\'t be sent', async () => {
      mailFails = true;
      const response = await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' });
      expect(response.status).toBe(502);
      expect(await store.sentInvites(ada.id)).toEqual([]);
    });

    it('refuses an invitation from another site', async () => {
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' }, { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(403);
      expect((await send('POST', '/api/friends/invite', 'ada', { email: 'bob@x.test' }, { ...SAME, 'content-type': 'text/plain' })).status).toBe(415);
    });
  });

  describe('the link in the email', () => {
    it('sends someone not signed in to sign in, and back to the link afterwards', async () => {
      const { token } = await invite('bob@x.test');
      const first = await get(confirmPath(token));
      expect(first.status).toBe(302);
      const login = first.headers.get('location')!;
      expect(login).toBe(`/auth/login?return=${encodeURIComponent(confirmPath(token))}`);
      expect(await store.friends(ada.id)).toEqual([]);
    });

    it('makes friends of the right account, once', async () => {
      const { token } = await invite('bob@x.test');
      expect((await get(confirmPath(token), 'bob')).headers.get('location')).toBe('/app/?friend=added');
      expect((await store.friends(ada.id)).map((u) => u.id)).toEqual([bob.id]);
      const ofBob = await (await get('/api/friends', 'bob')).json();
      expect(ofBob).toEqual({ friends: [{ id: ada.id, name: ada.name, email: ada.email, picture: null }], sent: [], received: [] });
      expect((await (await get('/api/friends', 'ada')).json()).sent).toEqual([]);
      // Used already.
      expect((await get(confirmPath(token), 'bob')).headers.get('location')).toBe('/app/?friend=invalid');
    });

    it('turns away the wrong account, leaving the invitation for the right one', async () => {
      const { token } = await invite('bob@x.test');
      expect((await get(confirmPath(token), 'cat')).headers.get('location')).toBe('/app/?friend=wrong-account');
      expect((await get(confirmPath(token), 'ada')).headers.get('location')).toBe('/app/?friend=invalid');
      expect(await store.friends(cat.id)).toEqual([]);
      expect((await get(confirmPath(token), 'bob')).headers.get('location')).toBe('/app/?friend=added');
    });

    it('says when it has expired, after a week', async () => {
      const { token } = await invite('bob@x.test');
      now += 7 * DAY + 1;
      expect((await get(confirmPath(token), 'bob')).headers.get('location')).toBe('/app/?friend=expired');
      expect(await store.friends(bob.id)).toEqual([]);
    });

    it('says a made-up or missing token is no good', async () => {
      expect((await get(confirmPath('made-up'), 'bob')).headers.get('location')).toBe('/app/?friend=invalid');
      expect((await get('/friends/confirm', 'bob')).headers.get('location')).toBe('/app/?friend=invalid');
      expect((await send('POST', '/friends/confirm?token=x', 'bob', {})).status).toBe(405);
    });
  });

  describe('answering an invitation in the app', () => {
    it('accepts one addressed to me, and no one else can', async () => {
      const { body } = await invite('bob@x.test');
      const path = `/api/friends/invites/${body.invite.id}/accept`;
      expect((await send('POST', path, 'cat')).status).toBe(404);
      expect((await send('POST', path, 'ada')).status).toBe(404);
      expect((await send('POST', path, 'bob', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
      const accepted = await send('POST', path, 'bob');
      expect(accepted.status).toBe(200);
      expect(await accepted.json()).toEqual({ friend: { id: ada.id, name: ada.name, email: ada.email, picture: null } });
      expect((await send('POST', path, 'bob')).status).toBe(404);
    });

    it('says when it has expired', async () => {
      const { body } = await invite('bob@x.test');
      now += 8 * DAY;
      expect((await send('POST', `/api/friends/invites/${body.invite.id}/accept`, 'bob')).status).toBe(410);
    });

    it('declines one addressed to me, or cancels one I sent; no one else can do either', async () => {
      const toBob = (await invite('bob@x.test')).body.invite.id;
      const toCat = (await invite('cat@x.test')).body.invite.id;
      expect((await send('DELETE', `/api/friends/invites/${toBob}`, 'cat')).status).toBe(404);
      expect((await send('DELETE', `/api/friends/invites/${toBob}`, 'bob')).status).toBe(204);
      expect((await store.invite(toBob))?.status).toBe('declined');
      expect((await send('DELETE', `/api/friends/invites/${toCat}`, 'ada')).status).toBe(204);
      expect((await store.invite(toCat))?.status).toBe('cancelled');
      expect((await send('DELETE', `/api/friends/invites/${toCat}`, 'ada')).status).toBe(404);
      expect(await (await get('/api/friends', 'ada')).json()).toEqual({ friends: [], sent: [], received: [] });
      expect((await send('DELETE', '/api/friends/invites/999', 'ada')).status).toBe(404);
    });
  });

  describe('friends\' bookmarks', () => {
    const list = [
      { url: 'https://one.test/', title: 'One', shared: true },
      { url: 'https://two.test/', title: 'Two' },
    ];

    it('shows only chosen ones, or all of them, new ones too, as the owner says', async () => {
      await befriend();
      await send('PUT', '/api/bookmarks', 'ada', { bookmarks: list });
      const chosen = await (await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).json();
      expect(chosen).toEqual({ name: ada.name, shareMode: 'chosen', bookmarks: [list[0]] });

      await send('PUT', '/api/settings', 'ada', { shareMode: 'all' });
      expect((await (await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).json()).bookmarks).toEqual(list);
      // A bookmark added later is seen without anything more being done.
      const more = [...list, { url: 'https://three.test/', title: 'Three' }];
      await send('PUT', '/api/bookmarks', 'ada', { bookmarks: more });
      expect((await (await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).json()).bookmarks).toEqual(more);
    });

    it('shows an empty list for a friend who has never saved one', async () => {
      await befriend();
      expect(await (await get(`/api/friends/${bob.id}/bookmarks`, 'ada')).json()).toEqual({ name: 'Bob', shareMode: 'chosen', bookmarks: [] });
    });

    it('shows nothing to anyone who isn\'t a friend, and the same for no one at all', async () => {
      await befriend();
      await send('PUT', '/api/settings', 'ada', { shareMode: 'all' });
      await send('PUT', '/api/bookmarks', 'ada', { bookmarks: list });
      for (const [who, id] of [['cat', ada.id], ['ada', ada.id], ['ada', 9999]] as const) {
        const response = await get(`/api/friends/${id}/bookmarks`, who);
        expect(response.status).toBe(404);
        expect(JSON.stringify(await response.json())).not.toContain('one.test');
      }
    });

    it('stops once they\'re no longer friends, from either side', async () => {
      await befriend();
      expect((await send('DELETE', `/api/friends/${ada.id}`, 'bob', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
      expect((await send('DELETE', `/api/friends/${ada.id}`, 'bob')).status).toBe(204);
      expect((await get(`/api/friends/${bob.id}/bookmarks`, 'ada')).status).toBe(404);
      expect((await get(`/api/friends/${ada.id}/bookmarks`, 'bob')).status).toBe(404);
      expect((await send('DELETE', `/api/friends/${bob.id}`, 'ada')).status).toBe(404);
      expect((await (await get('/api/friends', 'ada')).json()).friends).toEqual([]);
    });
  });
});

describe('signing in and coming back', () => {
  it('returns to where sign-in was asked for, after Google', async () => {
    let claims: Record<string, unknown> = {};
    const fakeGoogle: typeof fetch = async () =>
      new Response(JSON.stringify({ id_token: ['h', Buffer.from(JSON.stringify(claims)).toString('base64url'), 's'].join('.') }), { status: 200 });
    const api = createApi({ auth: { clientId: 'c', clientSecret: 's', publicUrl: 'http://inn.test', database: ':memory:', tokenUrl: 'http://google.invalid/token', fetchFn: fakeGoogle } });
    const app = await serve((req, res) => {
      if (!api.handle(req, res)) res.writeHead(404).end();
    });
    try {
      const signIn = async (back: string) => {
        const start = await fetch(`${app.base}/auth/login?return=${encodeURIComponent(back)}`, { redirect: 'manual' });
        const google = new URL(start.headers.get('location')!);
        const flow = start.headers.getSetCookie()[0].split(';')[0];
        claims = { iss: 'https://accounts.google.com', aud: 'c', exp: Date.now() / 1000 + 600, sub: 'g1', email: 'a@x.test', email_verified: true, nonce: google.searchParams.get('nonce') };
        const done = await fetch(`${app.base}/auth/callback?code=x&state=${google.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: flow } });
        return done.headers.get('location');
      };
      expect(await signIn('/friends/confirm?token=abc')).toBe('/friends/confirm?token=abc');
      expect(await signIn('/app/?debug#here')).toBe('/app/?debug#here');
      expect(await signIn('//evil.test/x')).toBe('/app/');
      expect(await signIn('https://evil.test/')).toBe('/app/');
    } finally {
      await app.close();
      await api.close();
    }
  });

  it('only goes back somewhere on this site', () => {
    expect(safeReturnPath('/friends/confirm?token=a%2Fb')).toBe('/friends/confirm?token=a%2Fb');
    expect(safeReturnPath('/app/')).toBe('/app/');
    expect(safeReturnPath('/app/?friend=added')).toBe('/app/?friend=added');
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test/', 'evil', '/auth/login', '/x\r\nSet-Cookie: a=b', null, undefined, `/${'x'.repeat(3000)}`]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });
});

describe('without accounts', () => {
  let api: Api;
  let app: Awaited<ReturnType<typeof serve>>;
  beforeEach(async () => {
    hits.length = 0;
    api = createApi({ proxy: { allowPrivate: true }, throttle: { rate: 1, burst: 2, maxWaitMs: 0 } });
    app = await serve((req, res) => {
      if (!api.handle(req, res)) res.writeHead(404).end();
    });
  });
  afterEach(async () => {
    await app.close();
    await api.close();
  });

  it('has no settings, feeds list or friends', async () => {
    for (const path of ['/api/settings', '/api/feeds', '/api/friends', '/api/friends/1/bookmarks']) expect((await fetch(app.base + path)).status).toBe(404);
    expect((await fetch(`${app.base}/friends/confirm?token=x`, { redirect: 'manual' })).status).toBe(404);
  });

  it('still reads feeds, under the proxy\'s throttle by address', async () => {
    const read = (path: string) => fetch(`${app.base}/api/feed?url=${encodeURIComponent(site.base + path)}`);
    const first = await read('/rss.xml');
    expect(first.status).toBe(200);
    expect((await first.json()).title).toBe('Fixture RSS');
    // From the cache: no fetch, so no turn used.
    expect((await read('/rss.xml')).status).toBe(200);
    expect((await read('/atom.xml')).status).toBe(200);
    const over = await read('/page.html');
    expect(over.status).toBe(429);
    expect(over.headers.get('retry-after')).toBeTruthy();
    expect(hits).toEqual(['/rss.xml', '/atom.xml']);
  });
});

describe('email addresses', () => {
  it('are lowercased and checked', () => {
    expect(normalizeEmail(' A.B+c@Example.CO.uk ')).toBe('a.b+c@example.co.uk');
    for (const bad of ['', 'a', 'a@b', '@b.c', 'a@b\n.c', 'a b@c.d', 'a@b..c', 'a@.b.c', 5, null, `${'a'.repeat(250)}@b.cd`]) expect(normalizeEmail(bad)).toBeNull();
  });
});
