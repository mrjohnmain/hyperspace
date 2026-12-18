import { createServer, type RequestListener, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync, deflateSync, brotliCompressSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { siteFetch, type SiteFetchOptions } from '../../server/siteFetch';
import { JarStore } from '../../server/cookieJar';
import { ProxyError } from '../../server/proxy';

function listen(handler: RequestListener): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
  });
}

interface Seen {
  method?: string;
  url?: string;
  headers: import('node:http').IncomingHttpHeaders;
  body: Buffer;
}

describe('siteFetch request contract', () => {
  let upstream: { server: Server; url: string };
  let seen: Seen[];
  const allow: SiteFetchOptions = { allowPrivate: true };

  beforeAll(async () => {
    seen = [];
    upstream = await listen((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('ok');
      });
    });
  });
  afterAll(() => { upstream.server.closeAllConnections(); upstream.server.close(); });

  it('GET returns status, content type, body Buffer, final URL, redirects/method, cookie metadata; no headers/raw cookies', async () => {
    seen.length = 0;
    const result = await siteFetch(`${upstream.url}/ok`, allow);
    expect(Buffer.isBuffer(result.body)).toBe(true);
    expect(result.body.toString()).toBe('ok');
    expect(result).toMatchObject({ status: 200, contentType: 'text/plain; charset=utf-8', finalUrl: `${upstream.url}/ok`, redirects: 0, method: 'GET' });
    expect(result.cookieMetadata).toEqual({ usedCookies: false, sentCookieHops: 0, receivedSetCookie: false, setCookieCount: 0, storedCookieCount: 0, deletedCookieCount: 0, ignoredCookieCount: 0 });
    expect(result).not.toHaveProperty('headers');
    expect(JSON.stringify(result)).not.toContain('set-cookie');
  });

  it('POST sends exact bytes including non-UTF8 and Content-Length/Type', async () => {
    seen.length = 0;
    const bytes = Buffer.from([0x00, 0xff, 0x41, 0x0a, 0x80]);
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: bytes, contentType: 'application/octet-stream' });
    expect(seen).toHaveLength(1);
    expect(seen[0].body).toEqual(bytes);
    expect(seen[0].headers['content-length']).toBe(String(bytes.length));
    expect(seen[0].headers['content-type']).toBe('application/octet-stream');
    expect(seen[0].method).toBe('POST');
  });

  it('string body is UTF-8 bytes exactly, and Uint8Array view is copied', async () => {
    seen.length = 0;
    const s = 'héllo☃';
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: s, contentType: 'text/plain' });
    expect(seen[0].body).toEqual(Buffer.from(s, 'utf8'));
    seen.length = 0;
    const backing = Buffer.from('xxabcdyy');
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: backing.subarray(2, 6), contentType: 'text/plain' });
    expect(seen[0].body.toString()).toBe('abcd');
  });

  it('POST with no body sends Content-Length: 0', async () => {
    seen.length = 0;
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', contentType: 'application/x-www-form-urlencoded' });
    expect(seen[0].body.length).toBe(0);
    expect(seen[0].headers['content-length']).toBe('0');
  });

  it('accepts Content-Type from headers allowlist, case-insensitively', async () => {
    seen.length = 0;
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'CONTENT-TYPE': 'text/custom; charset=utf-8' } });
    expect(seen[0].headers['content-type']).toBe('text/custom; charset=utf-8');
  });

  it.each(['Authorization', 'Cookie', 'Host', 'Content-Length', 'Transfer-Encoding', 'Origin', 'Referer', 'Connection', 'Proxy-Authorization'])('rejects caller header %s', async (header) => {
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { [header]: 'secret' } })).rejects.toMatchObject({ status: 400 });
  });

  it('allows browser-equivalent custom headers but never browser-controlled ones', async () => {
    seen.length = 0;
    await siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'X-CSRF-Token': 'token', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
    expect(seen[0].headers['x-csrf-token']).toBe('token');
    expect(seen[0].headers['x-requested-with']).toBe('XMLHttpRequest');
    expect(seen[0].headers.accept).toBe('application/json');
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'X-Forwarded-For': '127.0.0.1' } })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'x-http-method-override': 'DELETE' } })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects conflicting duplicate Content-Type and CRLF/header injection', async () => {
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', contentType: 'text/a', headers: { 'Content-Type': 'text/b' } })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'Content-Type': 'text/a\r\nX-Inject: 1' } })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', headers: { 'Content-Type ': 'text/a' } })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/post`, { ...allow, method: 'POST', body: 'x', contentType: 'text/a\nX: 1' })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects methods other than GET/POST and bodies on GET', async () => {
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'PUT' as never })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'DELETE' as never })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'GET', body: 'x' })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'GET', body: Buffer.alloc(0) })).resolves.toMatchObject({ status: 200 });
  });

  it('caps request bytes exactly at option and rejects one over with 413 before connecting', async () => {
    seen.length = 0;
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'POST', body: Buffer.alloc(101), maxRequestBytes: 100 })).rejects.toMatchObject({ status: 413 });
    expect(seen).toHaveLength(0);
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'POST', body: Buffer.alloc(100), maxRequestBytes: 100 })).resolves.toMatchObject({ status: 200 });
    expect(seen).toHaveLength(1);
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'POST', body: Buffer.alloc(100), maxBodyBytes: 99 })).rejects.toMatchObject({ status: 413 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'POST', body: Buffer.alloc(100), maxBodyBytes: 100, maxRequestBytes: 100 })).resolves.toMatchObject({ status: 200 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, method: 'POST', body: Buffer.alloc(100), maxBodyBytes: 100, maxRequestBytes: 101 })).rejects.toMatchObject({ status: 400 });
  });

  it('always sends safe identification, never caller credentials, even if jar absent', async () => {
    seen.length = 0;
    await siteFetch(`${upstream.url}/`, allow);
    expect(seen[0].headers['user-agent']).toMatch(/HyperSpace/);
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it('requires jar and jarKey together and rejects invalid keys', async () => {
    await expect(siteFetch(`${upstream.url}/`, { ...allow, jar: new JarStore() })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, jarKey: 'k' })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, jar: new JarStore(), jarKey: 'bad\nkey' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('siteFetch redirect method/body matrix', () => {
  let upstream: { server: Server; url: string };
  let seen: Seen[];
  const allow: SiteFetchOptions = { allowPrivate: true };
  let statusToSend = 302;
  let locationToSend = '/final';

  beforeAll(async () => {
    seen = [];
    upstream = await listen((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (req.url === '/hop') {
          const headers: Record<string, string> = {};
          if (locationToSend !== '__none__') headers.Location = locationToSend;
          res.writeHead(statusToSend, headers).end('redirect body');
        } else if (req.url === '/final') {
          res.writeHead(201, { 'Content-Type': 'text/plain' }).end('final');
        } else {
          res.writeHead(404).end();
        }
      });
    });
  });
  afterAll(() => { upstream.server.closeAllConnections(); upstream.server.close(); });

  const run = async (status: number, method: 'GET' | 'POST') => {
    statusToSend = status;
    locationToSend = '/final';
    seen.length = 0;
    const result = await siteFetch(`${upstream.url}/hop`, { ...allow, method, ...(method === 'POST' ? { body: Buffer.from('payload'), contentType: 'application/x-www-form-urlencoded' } : {}) });
    return { result, seen: [...seen] };
  };

  it.each([301, 302] as const)('%s POST becomes GET and drops body/Content-Type', async (status) => {
    const { result, seen: hops } = await run(status, 'POST');
    expect(hops.map((h) => h.method)).toEqual(['POST', 'GET']);
    expect(hops[0].body.toString()).toBe('payload');
    expect(hops[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(hops[1].body.length).toBe(0);
    expect(hops[1].headers['content-type']).toBeUndefined();
    expect(hops[1].headers['content-length']).toBeUndefined();
    expect(result).toMatchObject({ status: 201, method: 'GET', redirects: 1, finalUrl: `${upstream.url}/final` });
  });

  it.each([301, 302] as const)('%s GET stays GET', async (status) => {
    const { seen: hops } = await run(status, 'GET');
    expect(hops.map((h) => h.method)).toEqual(['GET', 'GET']);
  });

  it('303 converts POST to GET and drops body/Content-Type', async () => {
    const { result, seen: hops } = await run(303, 'POST');
    expect(hops.map((h) => h.method)).toEqual(['POST', 'GET']);
    expect(hops[1].body.length).toBe(0);
    expect(hops[1].headers['content-type']).toBeUndefined();
    expect(result.method).toBe('GET');
  });

  it('303 to GET drops caller Content-Type', async () => {
    statusToSend = 303; locationToSend = '/final'; seen.length = 0;
    await siteFetch(`${upstream.url}/hop`, { ...allow, method: 'GET', contentType: 'text/plan' });
    expect(seen[0].headers['content-type']).toBe('text/plan');
    expect(seen[1].headers['content-type']).toBeUndefined();
    expect(seen[1].method).toBe('GET');
  });

  it.each([307, 308] as const)('%s preserves POST body and Content-Type byte-for-byte', async (status) => {
    const { result, seen: hops } = await run(status, 'POST');
    expect(hops.map((h) => h.method)).toEqual(['POST', 'POST']);
    expect(hops[1].body).toEqual(Buffer.from('payload'));
    expect(hops[1].headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(hops[1].headers['content-length']).toBe('7');
    expect(result.method).toBe('POST');
  });

  it.each([307, 308] as const)('%s preserves GET as GET', async (status) => {
    const { seen: hops } = await run(status, 'GET');
    expect(hops.map((h) => h.method)).toEqual(['GET', 'GET']);
  });

  it('302 then later 307 preserves the GET/dropped body, not the original POST', async () => {
    seen.length = 0;
    let calls = 0;
    const server = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        calls++;
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (calls === 1) res.writeHead(302, { Location: '/hop2' }).end();
        else if (calls === 2) res.writeHead(307, { Location: '/final' }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('done');
      });
    });
    try {
      const result = await siteFetch(`${server.url}/start`, { ...allow, method: 'POST', body: 'payload', contentType: 'text/plain', maxRedirects: 5 });
      expect(seen.map((h) => h.method)).toEqual(['POST', 'GET', 'GET']);
      expect(seen.slice(1).every((h) => h.body.length === 0)).toBe(true);
      expect(result.redirects).toBe(2);
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it.each([300, 304, 305, 306])('%s with Location is not followed', async (status) => {
    statusToSend = status; locationToSend = '/final'; seen.length = 0;
    const result = await siteFetch(`${upstream.url}/hop`, allow);
    expect(result.status).toBe(status);
    expect(seen).toHaveLength(1);
    expect(result.redirects).toBe(0);
  });

  it('redirect without Location is returned, not followed', async () => {
    statusToSend = 302; locationToSend = '__none__'; seen.length = 0;
    const result = await siteFetch(`${upstream.url}/hop`, allow);
    expect(result.status).toBe(302);
    expect(seen).toHaveLength(1);
  });

  it('caps redirects exactly and fails with 508 on the next', async () => {
    statusToSend = 302; locationToSend = '/hop';
    await expect(siteFetch(`${upstream.url}/hop`, { ...allow, maxRedirects: 0 })).rejects.toMatchObject({ status: 508 });
    await expect(siteFetch(`${upstream.url}/hop`, { ...allow, maxRedirects: 3 })).rejects.toMatchObject({ status: 508 });
    const ok = await siteFetch(`${upstream.url}/hop`, { ...allow, maxRedirects: 0 }).catch((e) => e as ProxyError);
    expect(ok).toBeInstanceOf(ProxyError);
  });

  it('rejects invalid redirect targets with 400/403/502 and does not follow', async () => {
    seen.length = 0;
    statusToSend = 302; locationToSend = 'file:///etc/passwd';
    await expect(siteFetch(`${upstream.url}/hop`, allow)).rejects.toMatchObject({ status: 400 });
    locationToSend = 'https://user:pass@example.com/';
    await expect(siteFetch(`${upstream.url}/hop`, allow)).rejects.toMatchObject({ status: 400 });
    locationToSend = 'http://'; // resolves? actually may throw or be invalid
    // skip depending; test via a Location guaranteed parse failure below
  });

  it('rejects redirect to private addresses/ports when allowPrivate is false even if initial is a permitted name? (local fixture can only check URL policy via 403)', async () => {
    // With local fixtures we cannot reach a public initial target offline; this uses the same policy entry point by starting from a hostname that passes URL validation but resolves locally.
    await expect(siteFetch('http://localhost/', { allowPrivate: false, timeoutMs: 100, deadlineMs: 500 })).rejects.toMatchObject({ status: 403 });
  });
});

describe('siteFetch SSRF and URL policy', () => {
  it.each([
    'http://127.0.0.1/', 'http://127.255.255.254/', 'http://10.0.0.1/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/', 'http://[::1]/', 'http://[fe80::1]/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://0177.0.0.1/', 'http://[::ffff:127.0.0.1]/',
  ])('refuses private literal/obfuscated target %s when allowPrivate is false', async (url) => {
    await expect(siteFetch(url, { allowPrivate: false, timeoutMs: 50, deadlineMs: 200 })).rejects.toMatchObject({ status: 403 });
  });

  it.each(['http://example.com:22/', 'http://example.com:6379/', 'https://example.com:9200/'])('refuses unusual port %s', async (url) => {
    await expect(siteFetch(url, { allowPrivate: false, timeoutMs: 50, deadlineMs: 200 })).rejects.toMatchObject({ status: 403 });
  });

  it.each(['ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'gopher://x.test/', 'https://user:pass@example.com/', 'http://user@example.com/'])('refuses non-http(s)/credential URL %s', async (url) => {
    await expect(siteFetch(url, { allowPrivate: true, timeoutMs: 50, deadlineMs: 200 })).rejects.toMatchObject({ status: 400 });
  });

  it('refuses hostname resolving to loopback at connect time via guarded lookup, before hitting fixture', async () => {
    let hit = false;
    const server = await listen((_req, res) => { hit = true; res.writeHead(200).end('should not see'); });
    const port = (server.server.address() as AddressInfo).port;
    try {
      await expect(siteFetch(`http://localhost:${port}/`, { allowPrivate: false, timeoutMs: 100, deadlineMs: 500 })).rejects.toMatchObject({ status: 403 });
      expect(hit).toBe(false);
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('allowPrivate: true permits local fixture and any port', async () => {
    const server = await listen((_req, res) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'));
    try {
      const result = await siteFetch(`${server.url}/`, { allowPrivate: true });
      expect(result.status).toBe(200);
      expect(result.body.toString()).toBe('ok');
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('revalidates redirect target scheme, credentials, and host policy at every hop', async () => {
    const make = (location: string) => listen((_req, res) => res.writeHead(302, { Location: location }).end());
    const fileServer = await make('file:///etc/passwd');
    const credServer = await make('https://user:pass@example.com/');
    const badServer = await make('http://');
    try {
      await expect(siteFetch(`${fileServer.url}/`, { allowPrivate: true })).rejects.toMatchObject({ status: 400 });
      await expect(siteFetch(`${credServer.url}/`, { allowPrivate: true })).rejects.toMatchObject({ status: 400 });
      await expect(siteFetch(`${badServer.url}/`, { allowPrivate: true })).rejects.toMatchObject({ status: 502 });
    } finally {
      for (const s of [fileServer, credServer, badServer]) { s.server.closeAllConnections(); s.server.close(); }
    }
  });

  it('redirect to a URL with credentials is rejected even across multiple hops', async () => {
    const servers: { server: Server; url: string }[] = [];
    const last = await listen((_req, res) => res.writeHead(302, { Location: 'https://u:p@203.0.113.10/' }).end());
    servers.push(last);
    const first = await listen((_req, res) => res.writeHead(302, { Location: `${last.url}/` }).end());
    servers.push(first);
    try {
      await expect(siteFetch(`${first.url}/`, { allowPrivate: true, maxRedirects: 5 })).rejects.toMatchObject({ status: 400 });
    } finally { for (const s of servers) { s.server.closeAllConnections(); s.server.close(); } }
  });
});

describe('siteFetch cookies: initial jar handling and origin policy', () => {
  let upstream: { server: Server; url: string };
  let seen: Seen[];
  const allow: SiteFetchOptions = { allowPrivate: true };

  beforeAll(async () => {
    seen = [];
    upstream = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Set-Cookie': 'from-server=1; Path=/' }).end('ok');
      });
    });
  });
  afterAll(() => { upstream.server.closeAllConnections(); upstream.server.close(); });

  it('sends jar Cookie only to target host, isolates jar keys/hosts, reports metadata, never leaks in result', async () => {
    seen.length = 0;
    const jar = new JarStore();
    jar.setCookie('alice', 'sid=alice-secret', `${upstream.url}/`);
    jar.setCookie('bob', 'sid=bob-secret', `${upstream.url}/`);
    jar.setCookie('alice', 'other=host', 'http://example.com/');
    const alice = await siteFetch(`${upstream.url}/`, { ...allow, jar, jarKey: 'alice' });
    const bob = await siteFetch(`${upstream.url}/`, { ...allow, jar, jarKey: 'bob' });
    expect(seen[0].headers.cookie).toBe('sid=alice-secret');
    expect(seen[1].headers.cookie).toBe('sid=bob-secret');
    expect(alice.cookieMetadata).toMatchObject({ usedCookies: true, sentCookieHops: 1, receivedSetCookie: true, setCookieCount: 1, storedCookieCount: 1 });
    expect(bob.cookieMetadata).toMatchObject({ usedCookies: true, receivedSetCookie: true, setCookieCount: 1 });
    for (const result of [alice, bob]) {
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('alice-secret');
      expect(serialized).not.toContain('bob-secret');
      expect(serialized).not.toContain('from-server');
      expect(result).not.toHaveProperty('headers');
    }
    expect(jar.getCookieHeader('alice', `${upstream.url}/`)).toContain('from-server=1');
    expect(jar.getCookieHeader('bob', `${upstream.url}/`)).toContain('from-server=1');
    expect(jar.getCookieHeader('alice', 'http://example.com/')).toBe('other=host');
  });

  it('sends cookies across same-origin redirects and only as jar target', async () => {
    seen.length = 0;
    const jar = new JarStore();
    jar.setCookie('k', 'sid=1', `${upstream.url}/`);
    let calls = 0;
    const server = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        calls++; seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (calls < 3) res.writeHead(307, { Location: calls === 1 ? '/second' : '/final' }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('done');
      });
    });
    try {
      jar.setCookie('k', 'sid=1', `${server.url}/`);
      const result = await siteFetch(`${server.url}/first`, { ...allow, jar, jarKey: 'k' });
      expect(seen.map((h) => h.headers.cookie)).toEqual(['sid=1', 'sid=1', 'sid=1']); // all same origin
      expect(result.redirects).toBe(2);
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('initial request to cross-origin with explicit initiator strips jar cookies', async () => {
    seen.length = 0;
    const jar = new JarStore();
    jar.setCookie('k', 'sid=1', `${upstream.url}/`);
    const result = await siteFetch(`${upstream.url}/`, { ...allow, jar, jarKey: 'k', origin: 'https://page.example.com/site' });
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(result.cookieMetadata).toMatchObject({ usedCookies: false, sentCookieHops: 0, receivedSetCookie: true });
    // but response Set-Cookie is still stored for the target jar (server-side fetch), not returned to caller
    expect(jar.getCookieHeader('k', `${upstream.url}/`)).toContain('from-server=1');
  });

  it('origin option with same origin sends, with scheme/port/subdomain mismatch strips', async () => {
    const jar = new JarStore();
    jar.setCookie('k', 'sid=1', `${upstream.url}/`);
    const otherPort = new URL(upstream.url); otherPort.port = '1';
    const localhostOrigin = new URL(upstream.url); localhostOrigin.hostname = 'localhost';
    for (const [origin, expected] of [[upstream.url, true], [upstream.url.replace('http:', 'https:'), false], [otherPort.origin, false], [localhostOrigin.origin, false]] as [string, boolean][]) {
      seen.length = 0;
      const fresh = new JarStore();
      fresh.setCookie('k', 'sid=1', `${upstream.url}/`);
      await siteFetch(`${upstream.url}/`, { ...allow, jar: fresh, jarKey: 'k', origin });
      expect(Boolean(seen[0].headers.cookie)).toBe(expected);
    }
  });

  it('rejects conflicting origin aliases', async () => {
    await expect(siteFetch(`${upstream.url}/`, { ...allow, origin: 'https://a.test', initiator: 'https://b.test' })).rejects.toMatchObject({ status: 400 });
    await expect(siteFetch(`${upstream.url}/`, { ...allow, origin: 'not a url' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('siteFetch cross-origin redirects', () => {
  let a: { server: Server; url: string };
  let b: { server: Server; url: string };
  let seenA: Seen[];
  let seenB: Seen[];
  const allow: SiteFetchOptions = { allowPrivate: true };

  beforeAll(async () => {
    seenA = []; seenB = [];
    a = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        seenA.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (req.url === '/to-b-301') res.writeHead(301, { Location: `${b.url}/echo`, 'Set-Cookie': 'a-hop=1; Path=/' }).end();
        else if (req.url === '/to-b-307') res.writeHead(307, { Location: `${b.url}/echo` }).end();
        else if (req.url === '/to-b-back') res.writeHead(302, { Location: `${b.url}/back-to-a` }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('A body');
      });
    });
    b = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        seenB.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (req.url === '/back-to-a') res.writeHead(302, { Location: `${a.url}/back`, 'Set-Cookie': 'b-hop=1; Path=/' }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain', 'Set-Cookie': 'b-final=1; Path=/' }).end('B body');
      });
    });
    const bPort = new URL(b.url).port;
    b.url = `http://localhost:${bPort}`;
  });
  afterAll(() => { for (const s of [a, b]) { s.server.closeAllConnections(); s.server.close(); } });

  it('strips A and B cookies on cross-origin redirect, but stores cookies set by each hop', async () => {
    seenA.length = 0; seenB.length = 0;
    const jar = new JarStore();
    jar.setCookie('k', 'a-secret=1', `${a.url}/`);
    jar.setCookie('k', 'b-secret=1', `${b.url}/`);
    const result = await siteFetch(`${a.url}/to-b-301`, { ...allow, method: 'POST', body: 'postbody', contentType: 'text/plain', jar, jarKey: 'k' });
    expect(seenA[0].headers.cookie).toBe('a-secret=1'); // initial A
    expect(seenB[0].headers.cookie).toBeUndefined(); // cross-origin B stripped despite B jar cookie
    expect(seenB[0].method).toBe('GET'); // 301 POST→GET
    expect(seenB[0].headers['content-type']).toBeUndefined();
    expect(result.body.toString()).toBe('B body');
    expect(result.cookieMetadata).toMatchObject({ usedCookies: true, sentCookieHops: 1, receivedSetCookie: true, setCookieCount: 2 });
    expect(jar.getCookieHeader('k', `${a.url}/`)).toContain('a-hop=1');
    expect(jar.getCookieHeader('k', `${b.url}/`)).toContain('b-final=1'); // stored even though request cross-origin
    expect(jar.getCookieHeader('k', `${b.url}/`)).not.toContain('a-hop=1');
  });

  it('cross-origin 307 preserves method/body/Content-Type but strips cookies and caller Authorization is never present', async () => {
    seenA.length = 0; seenB.length = 0;
    const jar = new JarStore();
    jar.setCookie('k', 'a-secret=1', `${a.url}/`);
    jar.setCookie('k', 'b-secret=1', `${b.url}/`);
    const result = await siteFetch(`${a.url}/to-b-307`, { ...allow, method: 'POST', body: Buffer.from('bytes'), contentType: 'application/x-www-form-urlencoded', jar, jarKey: 'k' });
    expect(seenB[0].method).toBe('POST');
    expect(seenB[0].body.toString()).toBe('bytes');
    expect(seenB[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(seenB[0].headers.cookie).toBeUndefined();
    expect(seenB[0].headers.authorization).toBeUndefined();
    expect(result.status).toBe(200);
    expect(result.method).toBe('POST');
  });

  it('redirect back to initial origin is same-origin under fixed-initiator policy and may re-send A cookies, never B cookies to A', async () => {
    seenA.length = 0; seenB.length = 0;
    const jar = new JarStore();
    jar.setCookie('k', 'a-secret=1', `${a.url}/`);
    jar.setCookie('k', 'b-secret=1', `${b.url}/`);
    const result = await siteFetch(`${a.url}/to-b-back`, { ...allow, jar, jarKey: 'k' });
    expect(seenA[0].headers.cookie).toBe('a-secret=1');
    expect(seenB[0].headers.cookie).toBeUndefined();
    expect(seenA[1].url).toBe('/back');
    expect(seenA[1].headers.cookie).toBe('a-secret=1'); // fixed initiator A, back to A
    expect(seenA[1].headers.cookie).not.toContain('b-secret');
    expect(result.body.toString()).toBe('A body');
  });

  it('cross-origin Set-Cookie from redirect hop is not sent to initial origin later and does not leak host scopes', async () => {
    const jar = new JarStore();
    await siteFetch(`${a.url}/to-b-301`, { ...allow, jar, jarKey: 'k' });
    expect(jar.getCookieHeader('k', `${a.url}/`)).not.toContain('b-final');
    expect(jar.getCookieHeader('k', `${b.url}/`)).toContain('b-final');
  });
});

describe('siteFetch response handling, compression, limits, timing', () => {
  let upstream: { server: Server; url: string };
  const allow: SiteFetchOptions = { allowPrivate: true };

  beforeAll(async () => {
    upstream = await listen((req, res) => {
      switch (req.url) {
        case '/plain': res.writeHead(200, { 'Content-Type': 'text/plain' }).end('hello'); return;
        case '/gzip': res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'text/plain' }).end(gzipSync('zipped')); return;
        case '/x-gzip': res.writeHead(200, { 'Content-Encoding': 'x-gzip' }).end(gzipSync('xzipped')); return;
        case '/deflate': res.writeHead(200, { 'Content-Encoding': 'deflate' }).end(deflateSync('deflated')); return;
        case '/br': res.writeHead(200, { 'Content-Encoding': 'br' }).end(brotliCompressSync('brotli')); return;
        case '/identity': res.writeHead(200, { 'Content-Encoding': 'identity' }).end('identity'); return;
        case '/badgzip': res.writeHead(200, { 'Content-Encoding': 'gzip' }).end('not gzip'); return;
        case '/baddeflate': res.writeHead(200, { 'Content-Encoding': 'deflate' }).end('nope'); return;
        case '/unsupported': res.writeHead(200, { 'Content-Encoding': 'compress' }).end('data'); return;
        case '/bomb': res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(gzipSync(Buffer.alloc(2_000_000))); return;
        case '/big': res.writeHead(200, { 'Content-Type': 'text/plain' }).end(Buffer.alloc(5000)); return;
        case '/multi': res.writeHead(200, { 'Content-Encoding': 'gzip', 'Set-Cookie': ['one=1; Path=/', 'two=2; Path=/'] }).end(gzipSync('multi')); return;
        case '/missing-ct': res.writeHead(200).end('no content type'); return;
        case '/no-body-204': res.writeHead(204).end(); return;
        case '/cookies-redirect': res.writeHead(302, { Location: '/plain', 'Set-Cookie': ['redir=1; Path=/', 'bad=ignored; Domain=evil.test'] }).end(); return;
        case '/cookies-invalid': res.writeHead(200, { 'Set-Cookie': ['valid=1; Path=/', 'bad name=1', 'evil=1; Domain=evil.test', 'secure=1; Secure'] }).end('cookies'); return;
        case '/slow': return; // never responds
        case '/trickle': {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          let n = 0;
          const timer = setInterval(() => {
            n++;
            res.write('x');
            if (n === 50) { clearInterval(timer); res.end(); }
          }, 20);
          req.on('close', () => clearInterval(timer));
          return;
        }
        default: res.writeHead(404).end();
      }
    });
  });
  afterAll(() => { upstream.server.closeAllConnections(); upstream.server.close(); });

  it('decompresses gzip/x-gzip/deflate/br and passes identity', async () => {
    for (const [path, expected] of [['/gzip', 'zipped'], ['/x-gzip', 'xzipped'], ['/deflate', 'deflated'], ['/br', 'brotli'], ['/identity', 'identity']] as [string, string][]) {
      const result = await siteFetch(`${upstream.url}${path}`, allow);
      expect(result.body.toString()).toBe(expected);
    }
  });

  it('rejects corrupt compression with 502', async () => {
    await expect(siteFetch(`${upstream.url}/badgzip`, allow)).rejects.toMatchObject({ status: 502 });
    await expect(siteFetch(`${upstream.url}/baddeflate`, allow)).rejects.toMatchObject({ status: 502 });
  });

  it('rejects unsupported Content-Encoding with 502', async () => {
    await expect(siteFetch(`${upstream.url}/unsupported`, allow)).rejects.toMatchObject({ status: 502 });
  });

  it('caps plain and decompressed response bytes at maxBytes exactly', async () => {
    await expect(siteFetch(`${upstream.url}/big`, { ...allow, maxBytes: 4999 })).rejects.toMatchObject({ status: 413 });
    await expect(siteFetch(`${upstream.url}/big`, { ...allow, maxBytes: 5000 })).resolves.toMatchObject({ status: 200 });
    await expect(siteFetch(`${upstream.url}/bomb`, { ...allow, maxBytes: 100_000 })).rejects.toMatchObject({ status: 413 });
  });

  it('idle timeout rejects 504 for a server that never responds', async () => {
    const start = Date.now();
    await expect(siteFetch(`${upstream.url}/slow`, { ...allow, timeoutMs: 60, deadlineMs: 5000 })).rejects.toMatchObject({ status: 504 });
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('deadline catches a connection that trickles bytes before idle timeout', async () => {
    const start = Date.now();
    await expect(siteFetch(`${upstream.url}/trickle`, { ...allow, timeoutMs: 500, deadlineMs: 120 })).rejects.toMatchObject({ status: 504 });
    expect(Date.now() - start).toBeLessThan(1500);
  });

  it('overall deadline is shared across redirect hops, not reset per hop', async () => {
    const server = await listen((req, res) => {
      if (req.url === '/a') { setTimeout(() => res.writeHead(302, { Location: '/b' }).end(), 80); return; }
      if (req.url === '/b') { setTimeout(() => res.writeHead(200).end('late'), 80); return; }
      res.writeHead(404).end();
    });
    try {
      await expect(siteFetch(`${server.url}/a`, { ...allow, timeoutMs: 1000, deadlineMs: 100 })).rejects.toMatchObject({ status: 504 });
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('decodes multiple Content-Encoding layers in reverse order', async () => {
    const layered = brotliCompressSync(gzipSync('layered-body'));
    const server = await listen((_req, res) => {
      res.writeHead(200, { 'Content-Encoding': 'gzip, br', 'Content-Type': 'text/plain' }).end(layered);
    });
    try {
      const result = await siteFetch(`${server.url}/`, allow);
      expect(result.body.toString()).toBe('layered-body');
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('missing Content-Type defaults to application/octet-stream, 204 has empty body', async () => {
    expect((await siteFetch(`${upstream.url}/missing-ct`, allow)).contentType).toBe('application/octet-stream');
    const noBody = await siteFetch(`${upstream.url}/no-body-204`, allow);
    expect(noBody.status).toBe(204);
    expect(noBody.body.length).toBe(0);
  });

  it('invalid maxBytes/timeout/etc options are rejected with 400', async () => {
    for (const opts of [{ maxBytes: 0 }, { maxBytes: -1 }, { timeoutMs: 0 }, { deadlineMs: 0 }, { maxRedirects: -1 }, { maxRedirects: 101 }]) {
      await expect(siteFetch(`${upstream.url}/plain`, { ...allow, ...opts })).rejects.toMatchObject({ status: 400 });
    }
  });
});

describe('siteFetch response cookies stay in jar, never in result', () => {
  let upstream: { server: Server; url: string };
  const allow: SiteFetchOptions = { allowPrivate: true };
  beforeAll(async () => {
    upstream = await listen((req, res) => {
      switch (req.url) {
        case '/multi': res.writeHead(200, { 'Content-Type': 'text/plain', 'Set-Cookie': ['one=1; Path=/; HttpOnly', 'two=2; Path=/; SameSite=Lax', 'bad=ignored; Domain=evil.test'] }).end('ok'); return;
        case '/redirect': res.writeHead(302, { Location: '/final', 'Set-Cookie': 'redir=1; Path=/' }).end(); return;
        case '/final': res.writeHead(200, { 'Content-Type': 'text/plain' }).end('final'); return;
        case '/delete': res.writeHead(200, { 'Set-Cookie': 'gone=; Max-Age=0; Path=/' }).end('deleted'); return;
        case '/scope-bad': res.writeHead(200, { 'Set-Cookie': ['a=1; Domain=com', 'b=2; Domain=sub.example.com', 'c=3; Domain=127.0.0.1.evil.test'] }).end('bad'); return;
        case '/malformed': res.writeHead(200, { 'Set-Cookie': ['ok=1', 'bad name=2', 'noval', 'equals='] }).end('mal'); return;
        case '/secure-http': res.writeHead(200, { 'Set-Cookie': 'secure=1; Secure; Path=/' }).end('secure'); return;
        case '/expire': res.writeHead(200, { 'Set-Cookie': 'exp=1; Max-Age=3600; Expires=Thu, 01 Jan 2009 00:00:00 GMT' }).end('exp'); return;
        default: res.writeHead(404).end();
      }
    });
  });
  afterAll(() => { upstream.server.closeAllConnections(); upstream.server.close(); });

  it('parses multiple Set-Cookie headers into jar, including Expires comma not split, with metadata', async () => {
    const jar = new JarStore();
    const result = await siteFetch(`${upstream.url}/multi`, { ...allow, jar, jarKey: 'k' });
    expect(result.cookieMetadata).toMatchObject({ receivedSetCookie: true, setCookieCount: 3, storedCookieCount: 2, deletedCookieCount: 0, ignoredCookieCount: 1 });
    expect(jar.getCookieHeader('k', `${upstream.url}/`).split('; ').sort()).toEqual(['one=1', 'two=2']);
    const serialized = JSON.stringify(result);
    for (const secret of ['one=', 'two=', 'bad=', 'evil.test']) expect(serialized).not.toContain(secret);
  });

  it('stores cookies from redirect hops before following and sends on same-origin next hop', async () => {
    const jar = new JarStore();
    const result = await siteFetch(`${upstream.url}/redirect`, { ...allow, jar, jarKey: 'k' });
    expect(jar.getCookieHeader('k', `${upstream.url}/`)).toBe('redir=1');
    expect(result.finalUrl).toBe(`${upstream.url}/final`);
    expect(result.cookieMetadata).toMatchObject({ receivedSetCookie: true, setCookieCount: 1, storedCookieCount: 1, usedCookies: true, sentCookieHops: 1 }); // redirect sets before next request; next request carries it
  });

  it('response deletion removes matching jar cookie and reports deleted count', async () => {
    const jar = new JarStore();
    jar.setCookie('k', 'gone=1; Path=/', `${upstream.url}/`);
    const result = await siteFetch(`${upstream.url}/delete`, { ...allow, jar, jarKey: 'k' });
    expect(jar.getCookieHeader('k', `${upstream.url}/`)).toBe('');
    expect(result.cookieMetadata).toMatchObject({ deletedCookieCount: 1, storedCookieCount: 0 });
  });

  it('ignores Domain/public-suffix/parent-scope response cookies and keeps them out of jar', async () => {
    const jar = new JarStore();
    const result = await siteFetch(`${upstream.url}/scope-bad`, { ...allow, jar, jarKey: 'k' });
    expect(jar.cookieCount('k')).toBe(0);
    expect(result.cookieMetadata.ignoredCookieCount).toBe(3);
  });

  it('ignores malformed Set-Cookie lines but stores valid neighbors', async () => {
    const jar = new JarStore();
    const result = await siteFetch(`${upstream.url}/malformed`, { ...allow, jar, jarKey: 'k' });
    expect(jar.getCookieHeader('k', `${upstream.url}/`).split('; ').sort()).toEqual(['equals=', 'ok=1'].sort()); // equals empty value valid; bad name/noval ignored
    expect(result.cookieMetadata.ignoredCookieCount).toBe(2);
  });

  it('does not store Secure response cookie over cleartext HTTP', async () => {
    const jar = new JarStore();
    const result = await siteFetch(`${upstream.url}/secure-http`, { ...allow, jar, jarKey: 'k' });
    expect(jar.cookieCount('k')).toBe(0);
    expect(result.cookieMetadata).toMatchObject({ setCookieCount: 1, storedCookieCount: 0, ignoredCookieCount: 1 });
  });

  it('Max-Age takes precedence over Expires through response storing', async () => {
    const jar = new JarStore();
    await siteFetch(`${upstream.url}/expire`, { ...allow, jar, jarKey: 'k' });
    const cookie = jar.getCookies('k').find((c) => c.name === 'exp');
    expect(cookie?.expiresAt).toBeGreaterThan(Date.now() + 3_500_000);
  });

  it('without jar, Set-Cookie is observed/counted but never stored or returned', async () => {
    const result = await siteFetch(`${upstream.url}/multi`, allow);
    expect(result.cookieMetadata).toMatchObject({ receivedSetCookie: true, setCookieCount: 3, storedCookieCount: 0, deletedCookieCount: 0, ignoredCookieCount: 3 });
    expect(JSON.stringify(result)).not.toContain('one=');
  });

  it('per-jar isolation through fetch: cookies set for one key are invisible to another', async () => {
    const jar = new JarStore();
    await siteFetch(`${upstream.url}/multi`, { ...allow, jar, jarKey: 'one' });
    await siteFetch(`${upstream.url}/multi`, { ...allow, jar, jarKey: 'two' });
    jar.setCookie('two', 'onlytwo=1; Path=/', `${upstream.url}/`);
    expect(jar.getCookieHeader('one', `${upstream.url}/`)).not.toContain('onlytwo=1');
    expect(jar.getCookieHeader('two', `${upstream.url}/`)).toContain('onlytwo=1');
  });
});

describe('siteFetch misc isolation and metadata', () => {
  it('jar key isolation across concurrent fetches does not cross-contaminate', async () => {
    const seen: Seen[] = [];
    const server = await listen((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      });
    });
    try {
      const jar = new JarStore();
      jar.setCookie('a', 'sid=a', `${server.url}/`);
      jar.setCookie('b', 'sid=b', `${server.url}/`);
      await Promise.all([
        siteFetch(`${server.url}/`, { allowPrivate: true, jar, jarKey: 'a' }),
        siteFetch(`${server.url}/`, { allowPrivate: true, jar, jarKey: 'b' }),
        siteFetch(`${server.url}/`, { allowPrivate: true }),
      ]);
      const cookies = seen.map((s) => s.headers.cookie).sort();
      expect(cookies).toEqual(['sid=a', 'sid=b', undefined].sort());
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });

  it('result finalUrl reflects last redirect target, redirects and final method', async () => {
    const server = await listen((req, res) => {
      if (req.url === '/start') res.writeHead(307, { Location: '/mid' }).end();
      else if (req.url === '/mid') res.writeHead(308, { Location: '/end' }).end();
      else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('end');
    });
    try {
      const result = await siteFetch(`${server.url}/start`, { allowPrivate: true, method: 'POST', body: 'x', contentType: 'text/plain' });
      expect(result.finalUrl).toBe(`${server.url}/end`);
      expect(result.redirects).toBe(2);
      expect(result.method).toBe('POST');
    } finally { server.server.closeAllConnections(); server.server.close(); }
  });
});

describe('siteFetch HTTPS and Secure cookies (local TLS fixture)', () => {
  it('stores Secure over HTTPS, sends it HTTPS, strips on downgrade redirect, never to HTTP', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const https = await import('node:https');
    let dir: string;
    try {
      dir = mkdtempSync(join(tmpdir(), 'sitefetch-tls-'));
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'pipe' });
    } catch {
      return; // openssl not available; JarStore unit tests still cover Secure policy
    }
    const key = readFileSync(join(dir, 'key.pem'));
    const cert = readFileSync(join(dir, 'cert.pem'));
    const seen: { url?: string; cookie?: string }[] = [];
    const httpServer = await listen((req, res) => {
      seen.push({ url: req.url, cookie: req.headers.cookie });
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('http-final');
    });
    const tlsServer = https.createServer({ key, cert }, (req, res) => {
      seen.push({ url: req.url, cookie: req.headers.cookie });
      if (req.url === '/set') res.writeHead(200, { 'Set-Cookie': 'secure=1; Secure; HttpOnly; SameSite=None; Path=/', 'Content-Type': 'text/plain' }).end('set');
      else if (req.url === '/downgrade') res.writeHead(302, { Location: `${httpServer.url}/final` }).end();
      else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('https-final');
    });
    await new Promise<void>((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
    const tlsUrl = `https://127.0.0.1:${(tlsServer.address() as AddressInfo).port}`;
    const oldReject = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // local self-signed fixture only
    const jar = new JarStore();
    try {
      const setResult = await siteFetch(`${tlsUrl}/set`, { allowPrivate: true, jar, jarKey: 'k' });
      expect(setResult.cookieMetadata).toMatchObject({ receivedSetCookie: true, storedCookieCount: 1 });
      expect(jar.getCookies('k')[0]).toMatchObject({ secure: true, httpOnly: true, sameSite: 'None' });
      seen.length = 0;
      await siteFetch(`${tlsUrl}/echo`, { allowPrivate: true, jar, jarKey: 'k' });
      expect(seen[0].cookie).toBe('secure=1');
      seen.length = 0;
      const downgrade = await siteFetch(`${tlsUrl}/downgrade`, { allowPrivate: true, jar, jarKey: 'k' });
      expect(seen.map((s) => [s.url, s.cookie])).toEqual([['/downgrade', 'secure=1'], ['/final', undefined]]); // downgrade strips Secure/scope
      expect(downgrade.body.toString()).toBe('http-final');
      seen.length = 0;
      await siteFetch(`${httpServer.url}/final`, { allowPrivate: true, jar, jarKey: 'k' });
      expect(seen[0].cookie).toBeUndefined();
    } finally {
      if (oldReject === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = oldReject;
      await new Promise<void>((resolve) => { tlsServer.closeAllConnections(); tlsServer.close(() => resolve()); });
      httpServer.server.closeAllConnections();
      httpServer.server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});

type RedirectHandler = (req: IncomingMessage, res: ServerResponse, body: Buffer, urls: { a: string; b: string }) => void;

describe('siteFetch redirect credential and header isolation', () => {
  const createFixture = async (aHandler?: RedirectHandler, bHandler?: RedirectHandler) => {
    const seenA: Seen[] = [];
    const seenB: Seen[] = [];
    const urls = { a: '', b: '' };
    const makeHandler = (seen: Seen[], handlerName: string, custom?: RedirectHandler): RequestListener => (req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        seen.push({ method: req.method, url: req.url, headers: req.headers, body });
        if (custom) return custom(req, res, body, urls);
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end(handlerName);
      });
    };
    const a = await listen(makeHandler(seenA, 'A body', aHandler));
    const b = await listen(makeHandler(seenB, 'B body', bHandler));
    urls.a = a.url;
    urls.b = b.url.replace('127.0.0.1', 'localhost');
    const close = async () => {
      for (const s of [a.server, b.server]) {
        s.closeAllConnections();
        await new Promise<void>((resolve) => s.close(() => resolve()));
      }
    };
    return { a, b, urls, seenA, seenB, close };
  };

  const siteHeaders = {
    'X-CSRF-Token': 'csrf-token-secret',
    'CSRF-Token': 'csrf-alt-secret',
    'X-XSRF-Token': 'xsrf-secret',
    'X-Requested-With': 'XMLHttpRequest',
    'X-API-Key': 'api-key-secret',
    'X-Custom-Credential': 'custom-secret',
    Accept: 'application/vnd.hyperspace+json',
  };

  const expectNoSiteSecrets = (headers: import('node:http').IncomingHttpHeaders) => {
    for (const name of ['x-csrf-token', 'csrf-token', 'x-xsrf-token', 'x-requested-with', 'x-api-key', 'x-custom-credential']) {
      expect(headers[name], name).toBeUndefined();
    }
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    expect(headers.origin).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(headers.accept).toBe(siteHeaders.Accept);
  };

  const expectNoSourceHeaders = (headers: import('node:http').IncomingHttpHeaders) => {
    for (const name of ['x-csrf-token', 'csrf-token', 'x-xsrf-token', 'x-requested-with', 'x-api-key', 'x-custom-credential']) {
      expect(headers[name], name).toBeUndefined();
    }
    expect(headers.referer).toBeUndefined();
    expect(headers.origin).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(headers.accept).toBe(siteHeaders.Accept);
  };

  const expectSiteHeaders = (headers: import('node:http').IncomingHttpHeaders) => {
    expect(headers['x-csrf-token']).toBe(siteHeaders['X-CSRF-Token']);
    expect(headers['csrf-token']).toBe(siteHeaders['CSRF-Token']);
    expect(headers['x-xsrf-token']).toBe(siteHeaders['X-XSRF-Token']);
    expect(headers['x-requested-with']).toBe('XMLHttpRequest');
    expect(headers['x-api-key']).toBe('api-key-secret');
    expect(headers['x-custom-credential']).toBe('custom-secret');
    expect(headers.accept).toBe(siteHeaders.Accept);
  };

  it('same-origin 307 keeps jar cookies, all site headers, full Referer, Origin, body and Content-Type on every hop', async () => {
    const f = await createFixture((req, res, _body, urls) => {
      if (req.url === '/hop') res.writeHead(307, { Location: `${urls.a}/final` }).end();
      else res.writeHead(201, { 'Content-Type': 'text/plain' }).end('done');
    });
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      jar.setCookie('k', 'b-secret=1', `${f.urls.b}/`);
      const page = `${f.urls.a}/page/form?token=page-query-secret`;
      const result = await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: Buffer.from('payload'), contentType: 'application/x-www-form-urlencoded',
        headers: siteHeaders, jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a,
      });
      expect(result).toMatchObject({ status: 201, redirects: 1, method: 'POST', finalUrl: `${f.urls.a}/final` });
      expect(f.seenA).toHaveLength(2);
      for (const hop of f.seenA) {
        expect(hop.method).toBe('POST');
        expect(hop.body.toString()).toBe('payload');
        expect(hop.headers['content-type']).toBe('application/x-www-form-urlencoded');
        expect(hop.headers['content-length']).toBe('7');
        expectSiteHeaders(hop.headers);
        expect(hop.headers.cookie).toBe('a-secret=1');
        expect(hop.headers.referer).toBe(page);
        expect(hop.headers.origin).toBe(f.urls.a);
      }
      expect(f.seenB).toHaveLength(0);
    } finally { await f.close(); }
  });

  it.each([
    [301, 'GET'], [302, 'GET'], [303, 'GET'], [307, 'POST'], [308, 'POST'],
  ] as [number, 'GET' | 'POST'][])('cross-origin %s redirect %s never receives source jar cookies or site headers', async (status, expectedMethod) => {
    const f = await createFixture((req, res, _body, urls) => {
      expect(req.url).toBe('/hop');
      res.writeHead(status, { Location: `${urls.b}/echo?next=1` }).end();
    });
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      jar.setCookie('k', 'b-secret=1', `${f.urls.b}/`);
      const page = `${f.urls.a}/form/get?token=page-query-secret`;
      const result = await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: Buffer.from('payload'), contentType: 'application/x-www-form-urlencoded',
        headers: siteHeaders, jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a,
      });
      expect(f.seenA).toHaveLength(1);
      expect(f.seenA[0].headers.cookie).toBe('a-secret=1');
      expectSiteHeaders(f.seenA[0].headers);
      expect(f.seenA[0].headers.referer).toBe(page);
      expect(f.seenA[0].headers.origin).toBe(f.urls.a);
      expect(f.seenB).toHaveLength(1);
      const b = f.seenB[0];
      expect(b.url).toBe('/echo?next=1');
      expect(b.method).toBe(expectedMethod);
      expectNoSiteSecrets(b.headers);
      if (expectedMethod === 'POST') {
        expect(b.body.toString()).toBe('payload');
        expect(b.headers['content-type']).toBe('application/x-www-form-urlencoded');
        expect(b.headers['content-length']).toBe('7');
      } else {
        expect(b.body.length).toBe(0);
        expect(b.headers['content-type']).toBeUndefined();
        expect(b.headers['content-length']).toBeUndefined();
      }
      expect(result.method).toBe(expectedMethod);
      expect(result.redirects).toBe(1);
      expect(result.finalUrl).toBe(`${f.urls.b}/echo?next=1`);
      expect(jar.getCookieHeader('k', `${f.urls.b}/`)).toBe('b-secret=1');
    } finally { await f.close(); }
  });

  it('cross-origin GET 307/308 redirect drops caller Content-Type when no body is preserved', async () => {
    for (const status of [307, 308]) {
      const f = await createFixture((_req, res, _body, urls) => res.writeHead(status, { Location: `${urls.b}/echo` }).end());
      try {
        await siteFetch(`${f.urls.a}/hop`, {
          allowPrivate: true, method: 'GET', contentType: 'text/plan-secret', headers: siteHeaders,
          origin: f.urls.a, referer: `${f.urls.a}/start?token=page-query-secret`, originHeader: f.urls.a,
        });
        expect(f.seenA[0].headers['content-type']).toBe('text/plan-secret');
        expect(f.seenA[0].headers.origin).toBeUndefined();
        expect(f.seenB).toHaveLength(1);
        expect(f.seenB[0].method).toBe('GET');
        expect(f.seenB[0].body.length).toBe(0);
        expect(f.seenB[0].headers['content-type']).toBeUndefined();
        expectNoSiteSecrets(f.seenB[0].headers);
      } finally { await f.close(); }
    }
  });

  it('307 preserves zero-length POST body framing and Content-Type cross-origin without site secrets', async () => {
    const f = await createFixture((_req, res, _body, urls) => res.writeHead(307, { Location: `${urls.b}/echo` }).end());
    try {
      await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', contentType: 'application/x-www-form-urlencoded',
        headers: siteHeaders, origin: f.urls.a, referer: `${f.urls.a}/form?token=page-query-secret`, originHeader: f.urls.a,
      });
      expect(f.seenB).toHaveLength(1);
      expect(f.seenB[0].method).toBe('POST');
      expect(f.seenB[0].body.length).toBe(0);
      expect(f.seenB[0].headers['content-length']).toBe('0');
      expect(f.seenB[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
      expectNoSiteSecrets(f.seenB[0].headers);
    } finally { await f.close(); }
  });

  it('same-origin POST 303 becomes GET, drops body/Content-Type/Origin, but retains same-site credentials', async () => {
    const f = await createFixture((req, res, _body, urls) => {
      if (req.url === '/hop') res.writeHead(303, { Location: `${urls.a}/final` }).end();
      else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('done');
    });
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      const page = `${f.urls.a}/form?token=page-query-secret`;
      const result = await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a,
      });
      expect(f.seenA.map((h) => h.method)).toEqual(['POST', 'GET']);
      expect(f.seenA[1].body.length).toBe(0);
      expect(f.seenA[1].headers['content-type']).toBeUndefined();
      expect(f.seenA[1].headers['content-length']).toBeUndefined();
      expect(f.seenA[1].headers.origin).toBeUndefined();
      expect(f.seenA[1].headers.cookie).toBe('a-secret=1');
      expectSiteHeaders(f.seenA[1].headers);
      expect(f.seenA[1].headers.referer).toBe(page);
      expect(result.method).toBe('GET');
    } finally { await f.close(); }
  });

  it('redirect back to initial origin does not restore site headers, Referer, or Origin, though fixed-initiator jar may resend A cookies', async () => {
    const f = await createFixture(
      (req, res, _body, urls) => {
        if (req.url === '/start') res.writeHead(307, { Location: `${urls.b}/middle` }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('A final');
      },
      (_req, res, _body, urls) => res.writeHead(307, { Location: `${urls.a}/final` }).end(),
    );
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      jar.setCookie('k', 'b-secret=1', `${f.urls.b}/`);
      const page = `${f.urls.a}/deep/form?token=page-query-secret`;
      const result = await siteFetch(`${f.urls.a}/start`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a, maxRedirects: 5,
      });
      expect(result).toMatchObject({ status: 200, redirects: 2, method: 'POST', finalUrl: `${f.urls.a}/final` });
      expect(f.seenA.map((h) => h.url)).toEqual(['/start', '/final']);
      expect(f.seenB.map((h) => h.url)).toEqual(['/middle']);
      expectSiteHeaders(f.seenA[0].headers);
      expectNoSourceHeaders(f.seenA[1].headers);
      expect(f.seenA[1].headers.cookie).toBe('a-secret=1');
      expect(f.seenA[1].body.toString()).toBe('payload');
      expect(f.seenA[1].headers['content-type']).toBe('text/plain');
      expectNoSiteSecrets(f.seenB[0].headers);
      expect(f.seenB[0].body.toString()).toBe('payload');
      expect(f.seenB[0].headers['content-type']).toBe('text/plain');
    } finally { await f.close(); }
  });

  it('redirect back to initial origin after cross-origin 303 becomes GET with body/type/Origin dropped and no site headers restored', async () => {
    const f = await createFixture(
      (req, res, _body, urls) => {
        if (req.url === '/start') res.writeHead(303, { Location: `${urls.b}/middle` }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('A final');
      },
      (_req, res, _body, urls) => res.writeHead(303, { Location: `${urls.a}/final` }).end(),
    );
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      const page = `${f.urls.a}/form?token=page-query-secret`;
      await siteFetch(`${f.urls.a}/start`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a,
      });
      expect(f.seenA[1].method).toBe('GET');
      expect(f.seenA[1].body.length).toBe(0);
      expect(f.seenA[1].headers['content-type']).toBeUndefined();
      expect(f.seenA[1].headers.origin).toBeUndefined();
      expect(f.seenA[1].headers.cookie).toBe('a-secret=1');
      expectNoSourceHeaders(f.seenA[1].headers);
      expectNoSiteSecrets(f.seenB[0].headers);
      expect(f.seenB[0].method).toBe('GET');
    } finally { await f.close(); }
  });

  it('cross-origin redirect chain to a second B URL stays stripped, including B-to-B hops', async () => {
    const f = await createFixture(
      (_req, res, _body, urls) => res.writeHead(302, { Location: `${urls.b}/first` }).end(),
      (req, res, _body, urls) => req.url === '/first'
        ? res.writeHead(302, { Location: `${urls.b}/second` }).end()
        : res.writeHead(200, { 'Content-Type': 'text/plain' }).end('B final'),
    );
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'b-secret=1', `${f.urls.b}/`);
      await siteFetch(`${f.urls.a}/start`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        jar, jarKey: 'k', origin: f.urls.a, referer: `${f.urls.a}/form?token=page-query-secret`, originHeader: f.urls.a, maxRedirects: 5,
      });
      expect(f.seenB.map((h) => h.url)).toEqual(['/first', '/second']);
      for (const hop of f.seenB) expectNoSiteSecrets(hop.headers);
    } finally { await f.close(); }
  });

  it('alternate host spelling for the same service is a different origin and strips secrets', async () => {
    const f = await createFixture((_req, res, _body, urls) => {
      const alias = urls.b.replace('localhost', '127.0.0.1');
      res.writeHead(307, { Location: `${alias}/echo` }).end();
    });
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'a-secret=1', `${f.urls.a}/`);
      const alias = f.urls.b.replace('localhost', '127.0.0.1');
      jar.setCookie('k', 'alias-secret=1', `${alias}/`);
      const result = await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        jar, jarKey: 'k', origin: f.urls.a, referer: `${f.urls.a}/form?token=page-query-secret`, originHeader: f.urls.a, timeoutMs: 5000,
      });
      expect(result.status).toBe(200);
      expect(f.seenB).toHaveLength(1);
      expectNoSiteSecrets(f.seenB[0].headers);
      expect(f.seenB[0].body.toString()).toBe('payload');
    } finally { await f.close(); }
  });

  it('initial cross-origin form POST sends only credential-free protocol headers and preserves body type', async () => {
    const f = await createFixture(undefined, (_req, res) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end('B ok'));
    try {
      const jar = new JarStore();
      jar.setCookie('k', 'b-secret=1', `${f.urls.b}/`);
      const page = `${f.urls.a}/form?token=page-query-secret`;
      await siteFetch(`${f.urls.b}/submit`, {
        allowPrivate: true, method: 'POST', body: 'field=value', contentType: 'application/x-www-form-urlencoded',
        headers: siteHeaders, jar, jarKey: 'k', origin: f.urls.a, referer: page, originHeader: f.urls.a,
      });
      expect(f.seenB).toHaveLength(1);
      expectNoSiteSecrets(f.seenB[0].headers);
      expect(f.seenB[0].body.toString()).toBe('field=value');
      expect(f.seenB[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
      expect(f.seenB[0].headers['content-length']).toBe('11');
    } finally { await f.close(); }
  });

  it('cross-origin redirects still revalidate target URLs and enforce redirect cap without leaking secrets', async () => {
    const f = await createFixture((_req, res, _body, urls) => res.writeHead(302, { Location: `${urls.b}/next` }).end(), (_req, res, _body, urls) => {
      res.writeHead(302, { Location: `${urls.a}/final` }).end();
    });
    try {
      await expect(siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        origin: f.urls.a, referer: `${f.urls.a}/form?token=page-query-secret`, originHeader: f.urls.a, maxRedirects: 1,
      })).rejects.toMatchObject({ status: 508 });
      expect(f.seenB).toHaveLength(1);
      expectNoSiteSecrets(f.seenB[0].headers);
      expect(f.seenA.map((h) => h.url)).toEqual(['/hop']);
    } finally { await f.close(); }

    const g = await createFixture((_req, res) => res.writeHead(302, { Location: 'https://user:pass@example.com/' }).end());
    try {
      await expect(siteFetch(`${g.urls.a}/hop`, { allowPrivate: true, headers: siteHeaders, origin: g.urls.a })).rejects.toMatchObject({ status: 400 });
      expect(g.seenB).toHaveLength(0);
    } finally { await g.close(); }

    const h = await createFixture((_req, res) => res.writeHead(302, { Location: 'file:///etc/passwd' }).end());
    try {
      await expect(siteFetch(`${h.urls.a}/hop`, { allowPrivate: true, headers: siteHeaders, origin: h.urls.a })).rejects.toMatchObject({ status: 400 });
    } finally { await h.close(); }
  });

  it('mixed-case and non-X CSRF header names are stripped on cross-origin redirect', async () => {
    const f = await createFixture((_req, res, _body, urls) => res.writeHead(307, { Location: `${urls.b}/echo` }).end());
    try {
      await siteFetch(`${f.urls.a}/hop`, {
        allowPrivate: true, method: 'POST', body: 'x', contentType: 'text/plain', origin: f.urls.a,
        headers: { 'CSRF-Token': 'one', 'x-XsRf-ToKeN': 'two', 'X-Request-Token': 'three', 'X-Custom': 'four', Accept: 'application/json' },
      });
      const headers = f.seenB[0].headers;
      for (const name of ['csrf-token', 'x-xsrf-token', 'x-request-token', 'x-custom']) expect(headers[name]).toBeUndefined();
      expect(headers.accept).toBe('application/json');
    } finally { await f.close(); }
  });

  it('HTTPS to HTTP and HTTP to HTTPS redirects are origin changes and strip site headers', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const https = await import('node:https');
    let dir: string;
    try {
      dir = mkdtempSync(join(tmpdir(), 'sitefetch-redirect-tls-'));
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'pipe' });
    } catch {
      return;
    }
    const key = readFileSync(join(dir, 'key.pem'));
    const cert = readFileSync(join(dir, 'cert.pem'));
    const seenA: Seen[] = [];
    const seenB: Seen[] = [];
    const record = (seen: Seen[]) => (req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
        if (req.url === '/hop') res.writeHead(307, { Location: `${bUrl}/echo` }).end();
        else if (req.url === '/reverse') res.writeHead(307, { Location: `${aUrl}/echo` }).end();
        else res.writeHead(200, { 'Content-Type': 'text/plain' }).end('final');
      });
    };
    const httpsServer = https.createServer({ key, cert }, record(seenA));
    const httpServer = createServer(record(seenB));
    await new Promise<void>((resolve) => httpsServer.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const aUrl = `https://127.0.0.1:${(httpsServer.address() as AddressInfo).port}`;
    const bUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    const oldReject = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    try {
      await siteFetch(`${aUrl}/hop`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        origin: aUrl, referer: `${aUrl}/form?token=page-query-secret`, originHeader: aUrl,
      });
      expect(seenB).toHaveLength(1);
      expect(seenB[0].method).toBe('POST');
      expect(seenB[0].body.toString()).toBe('payload');
      expect(seenB[0].headers['content-type']).toBe('text/plain');
      expectNoSiteSecrets(seenB[0].headers);

      seenA.length = 0; seenB.length = 0;
      await siteFetch(`${bUrl}/reverse`, {
        allowPrivate: true, method: 'POST', body: 'payload', contentType: 'text/plain', headers: siteHeaders,
        origin: bUrl, referer: `${bUrl}/form?token=page-query-secret`, originHeader: bUrl,
      });
      expect(seenA).toHaveLength(1);
      expect(seenA[0].method).toBe('POST');
      expect(seenA[0].body.toString()).toBe('payload');
      expect(seenA[0].headers['content-type']).toBe('text/plain');
      expectNoSiteSecrets(seenA[0].headers);
    } finally {
      if (oldReject === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = oldReject;
      httpsServer.closeAllConnections(); httpServer.closeAllConnections();
      await Promise.all([
        new Promise<void>((resolve) => httpsServer.close(() => resolve())),
        new Promise<void>((resolve) => httpServer.close(() => resolve())),
      ]);
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
