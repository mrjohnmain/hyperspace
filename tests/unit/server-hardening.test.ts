/** Edge cases in the server that a hostile caller, a misbehaving site, or a slip in setup could hit. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi, type Api } from '../../server/api';
import { createAppHandler } from '../../server/app';
import { createProxyMiddleware, guardedFetch, ProxyError } from '../../server/proxy';
import { loadSecrets } from '../../server/secrets';
import { SESSION_TTL_MS } from '../../server/store';
import { sqliteStore } from '../../server/store-sqlite';

function listen(handler: RequestListener): Promise<{ server: Server; url: string; port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

function stop(server: Server): void {
  server.closeAllConnections();
  server.close();
}

/** Sends a path exactly as written, which fetch would have normalised. */
function rawGet(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    })
      .on('error', reject)
      .end();
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('request targets the URL parser refuses', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof listen>>;
  let api: Api;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-hardening-'));
    writeFileSync(join(dir, 'index.html'), '<title>Home</title>');
    api = createApi();
    app = await listen(createAppHandler(dir, api));
  });
  afterAll(() => {
    stop(app.server);
    api.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers 400, and keeps serving', async () => {
    // `//` alone is a host-less URL, which new URL() throws on: that once took the whole server down.
    expect(await rawGet(app.port, '//')).toBe(400);
    expect(await rawGet(app.port, '//?url=x')).toBe(400);
    expect(await rawGet(app.port, '/')).toBe(200);
  });
});

describe('the proxy against misbehaving sites', () => {
  let upstream: Awaited<ReturnType<typeof listen>>;
  beforeAll(async () => {
    upstream = await listen((req, res) => {
      const zipped = gzipSync(Buffer.alloc(200_000, 'a'));
      switch (req.url) {
        case '/gzip-cut':
          // Promises the lot, sends some, then hangs up.
          res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': zipped.length });
          res.write(zipped.subarray(0, 50));
          setTimeout(() => res.destroy(), 20);
          return;
        case '/gzip-stall':
          res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': zipped.length });
          res.write(zipped.subarray(0, 50));
          return; // ...and never another byte.
        case '/drip': {
          // A byte at a time, each well inside the idle timeout, so only a deadline stops it.
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          const timer = setInterval(() => res.write('.'), 20);
          res.on('close', () => clearInterval(timer));
          return;
        }
        case '/bad-location':
          res.writeHead(302, { Location: 'http://[oops/' }).end();
          return;
        default:
          res.writeHead(200).end('ok');
      }
    });
  });
  afterAll(() => stop(upstream.server));

  it('reports a compressed response cut off part way, rather than waiting forever', async () => {
    await expect(guardedFetch(`${upstream.url}/gzip-cut`, { allowPrivate: true, timeoutMs: 2000 })).rejects.toMatchObject({ status: 502 });
  });

  it('times out a compressed response that stalls', async () => {
    await expect(guardedFetch(`${upstream.url}/gzip-stall`, { allowPrivate: true, timeoutMs: 150 })).rejects.toMatchObject({ status: 504 });
  });

  it('gives up on a response that trickles in forever', async () => {
    const started = Date.now();
    await expect(guardedFetch(`${upstream.url}/drip`, { allowPrivate: true, timeoutMs: 100, deadlineMs: 300 })).rejects.toMatchObject({ status: 504 });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('calls an unreadable redirect a bad response, not its own failure', async () => {
    const failure = await guardedFetch(`${upstream.url}/bad-location`, { allowPrivate: true }).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ProxyError);
    expect((failure as ProxyError).status).toBe(502);
  });
});

describe('static files', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof listen>>;
  let api: Api;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-static-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<title>Home</title>');
    writeFileSync(join(dir, 'assets', 'big.js'), Buffer.alloc(8 * 1024 * 1024, 'x'));
    api = createApi();
    app = await listen(createAppHandler(dir, api));
  });
  afterAll(() => {
    stop(app.server);
    api.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Starts downloading the big file, then hangs up after the first chunk. */
  const abandon = () =>
    new Promise<void>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: app.port, path: '/assets/big.js' }, (res) => {
        res.once('data', () => {
          req.destroy();
          resolve();
        });
      });
      req.on('error', () => undefined);
      req.on('close', () => resolve());
      req.setTimeout(5000, () => reject(new Error('no answer')));
      req.end();
    });

  it.skipIf(process.platform === 'win32')('closes the file when the download is abandoned', async () => {
    const open = () => readdirSync('/dev/fd').length;
    await abandon(); // Warms up anything opened once.
    await sleep(100);
    const before = open();
    for (let i = 0; i < 10; i++) await abandon();
    await sleep(200);
    expect(open() - before).toBeLessThan(5);
  });
});

describe('the secrets file, when broken', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-secrets-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('says where it is broken without repeating what is in it', () => {
    writeFileSync(join(dir, 'hyperspace.secrets.json'), 'TOPSECRETVALUE', { mode: 0o600 });
    expect(() => loadSecrets({}, dir)).toThrow(/isn't valid JSON/);
    expect(() => loadSecrets({}, dir)).not.toThrow(/TOPSECRET/);
    writeFileSync(join(dir, 'hyperspace.secrets.json'), '{ "google": { "clientSecret": "TOPSECRET" } } x', { mode: 0o600 });
    expect(() => loadSecrets({}, dir)).toThrow(/position \d+/);
    expect(() => loadSecrets({}, dir)).not.toThrow(/TOPSECRET/);
  });

  it('reads a file saved with a byte-order mark, as some editors do', () => {
    writeFileSync(join(dir, 'hyperspace.secrets.json'), '﻿{ "publicUrl": "https://inn.test" }', { mode: 0o600 });
    expect(loadSecrets({}, dir).env.VRB_PUBLIC_URL).toBe('https://inn.test');
  });
});

describe('the accounts database', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-db-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('sets itself up all at once or not at all', () => {
    const path = join(dir, 'accounts.db');
    // Something in the way of the last table makes setting up fail part way.
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE bookmarks (x)');
    db.close();
    expect(() => sqliteStore(path)).toThrow();
    const after = new DatabaseSync(path);
    const tables = (after.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name);
    after.close();
    expect(tables).toEqual(['bookmarks']);
  });

  it('opens a database another server has just set up', async () => {
    const path = join(dir, 'accounts.db');
    const first = sqliteStore(path);
    const second = sqliteStore(path);
    const user = await first.signedIn({ sub: 's', email: 'a@x.test', name: 'A' });
    expect((await second.sessionUser(await first.createSession(user.id)))?.id).toBe(user.id);
    await first.close();
    await second.close();
  });

  it('says when a session has been kept going, so its cookie can be too', async () => {
    let now = 1_000_000;
    const store = sqliteStore(':memory:', () => now);
    const token = await store.createSession((await store.signedIn({ sub: 's', email: 'a@x.test', name: 'A' })).id);
    let renewals = 0;
    await store.sessionUser(token, () => renewals++);
    expect(renewals).toBe(0);
    now += 2 * 24 * 60 * 60 * 1000;
    await store.sessionUser(token, () => renewals++);
    await store.sessionUser(token, () => renewals++);
    expect(renewals).toBe(1);
    await store.close();
  });
});

describe('a session in use', () => {
  let dir: string;
  let api: Api;
  let app: Awaited<ReturnType<typeof listen>>;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-session-'));
    api = createApi({ auth: { clientId: 'c', clientSecret: 's', publicUrl: 'http://inn.test', database: join(dir, 'accounts.db') } });
    app = await listen((req, res) => {
      if (!api.handle(req, res)) res.writeHead(404).end();
    });
  });
  afterEach(async () => {
    stop(app.server);
    await api.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** A session made `ageMs` ago, straight in the database. */
  const sessionMade = async (ageMs: number) => {
    const store = sqliteStore(join(dir, 'accounts.db'), () => Date.now() - ageMs);
    const token = await store.createSession((await store.signedIn({ sub: 's', email: 'a@x.test', name: 'A' })).id);
    await store.close();
    return token;
  };

  it('keeps its cookie as long as the session, from when it was last used', async () => {
    const token = await sessionMade(2 * 24 * 60 * 60 * 1000);
    const response = await fetch(`${app.url}/api/me`, { headers: { cookie: `vrb_session=${token}` } });
    expect((await response.json()).user).toMatchObject({ email: 'a@x.test' });
    const cookie = response.headers.getSetCookie().find((c) => c.startsWith('vrb_session='));
    expect(cookie).toContain(`vrb_session=${token}`);
    expect(cookie).toContain(`Max-Age=${SESSION_TTL_MS / 1000}`);
    expect(cookie).toContain('HttpOnly');
  });

  it('leaves the cookie alone when the session was used recently', async () => {
    const token = await sessionMade(0);
    const response = await fetch(`${app.url}/api/me`, { headers: { cookie: `vrb_session=${token}` } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe('the proxy middleware on its own', () => {
  it('refuses a request target it cannot read, rather than throwing where nothing catches it', async () => {
    const app = await listen(createProxyMiddleware({ allowPrivate: true }));
    try {
      expect(await rawGet(app.port, '//')).toBe(400);
    } finally {
      stop(app.server);
    }
  });
});
