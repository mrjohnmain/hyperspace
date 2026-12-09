import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProxyMiddleware, guardedFetch, isBlockedAddress, ProxyError, validateTarget, type ProxyOptions } from '../../server/proxy';

function listen(handler: RequestListener): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
    });
  });
}

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1', '127.255.255.254', '10.0.0.1', '10.255.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '100.64.0.1', '0.0.0.0', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1', '64:ff9b::7f00:1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:169.254.169.254',
  ])('blocks %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '172.15.0.1', '192.167.1.1', '2606:4700::1111', '::ffff:8.8.8.8'])('allows %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });

  it('blocks anything that is not an IP', () => {
    expect(isBlockedAddress('example.com')).toBe(true);
  });
});

describe('validateTarget', () => {
  const rejects = (url: string, status: number) => {
    try {
      validateTarget(url);
    } catch (err) {
      expect(err).toBeInstanceOf(ProxyError);
      expect((err as ProxyError).status).toBe(status);
      return;
    }
    throw new Error(`Expected ${url} to be rejected`);
  };

  it('accepts ordinary web URLs', () => {
    expect(validateTarget('https://example.com/a?b=c').hostname).toBe('example.com');
    expect(validateTarget('http://example.com:8080/').port).toBe('8080');
  });

  it.each(['not a url', 'ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'gopher://x.test/', 'https://user:pw@example.com/'])('rejects %s', (url) => {
    rejects(url, 400);
  });

  it.each([
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    // Obfuscated forms of loopback, which URL parsing normalises.
    'http://2130706433/',
    'http://0x7f.0.0.1/',
    'http://0177.0.0.1/',
    'http://[::ffff:127.0.0.1]/',
  ])('refuses private address %s', (url) => {
    rejects(url, 403);
  });

  it.each(['http://example.com:22/', 'http://example.com:6379/', 'https://example.com:9200/'])('refuses unusual port %s', (url) => {
    rejects(url, 403);
  });

  it('permits private targets only when explicitly allowed', () => {
    expect(validateTarget('http://127.0.0.1:9000/', true).port).toBe('9000');
  });
});

describe('guardedFetch', () => {
  let upstream: { server: Server; url: string };
  const seenHeaders: Record<string, string | string[] | undefined>[] = [];
  const allow: ProxyOptions = { allowPrivate: true };

  beforeAll(async () => {
    upstream = await listen((req, res) => {
      seenHeaders.push(req.headers);
      switch (req.url) {
        case '/ok':
          res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'a=b' }).end('<p>ok</p>');
          return;
        case '/redirect':
          res.writeHead(302, { Location: '/ok' }).end();
          return;
        case '/to-file':
          res.writeHead(302, { Location: 'file:///etc/passwd' }).end();
          return;
        case '/loop':
          res.writeHead(302, { Location: '/loop' }).end();
          return;
        case '/gzip':
          res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'text/plain' }).end(gzipSync('zipped'));
          return;
        case '/badgzip':
          res.writeHead(200, { 'Content-Encoding': 'gzip' }).end('not gzip');
          return;
        case '/big':
          res.writeHead(200).end(Buffer.alloc(5000));
          return;
        case '/bomb':
          res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(gzipSync(Buffer.alloc(5_000_000)));
          return;
        case '/missing':
          res.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>nope</h1>');
          return;
        case '/slow':
          return; // Never responds.
        default:
          res.writeHead(200).end();
      }
    });
  });

  afterAll(() => {
    upstream.server.closeAllConnections();
    upstream.server.close();
  });

  it('returns the body and type', async () => {
    const result = await guardedFetch(`${upstream.url}/ok`, allow);
    expect(result).toMatchObject({ status: 200, contentType: 'text/html', finalUrl: `${upstream.url}/ok` });
    expect(result.body.toString()).toBe('<p>ok</p>');
  });

  it('follows redirects, reporting where it ended up', async () => {
    const result = await guardedFetch(`${upstream.url}/redirect`, allow);
    expect(result.finalUrl).toBe(`${upstream.url}/ok`);
    expect(result.body.toString()).toBe('<p>ok</p>');
  });

  it('applies policy to redirect targets', async () => {
    await expect(guardedFetch(`${upstream.url}/to-file`, allow)).rejects.toThrow('Only http and https');
  });

  it('stops redirect loops', async () => {
    await expect(guardedFetch(`${upstream.url}/loop`, { ...allow, maxRedirects: 3 })).rejects.toThrow('Too many redirects');
  });

  it('passes through a site\'s error pages', async () => {
    const result = await guardedFetch(`${upstream.url}/missing`, allow);
    expect(result.status).toBe(404);
    expect(result.body.toString()).toBe('<h1>nope</h1>');
  });

  it('decompresses when a server insists on compressing', async () => {
    expect((await guardedFetch(`${upstream.url}/gzip`, allow)).body.toString()).toBe('zipped');
  });

  it('reports corrupt compression', async () => {
    await expect(guardedFetch(`${upstream.url}/badgzip`, allow)).rejects.toThrow('Bad response');
  });

  it('caps response size', async () => {
    await expect(guardedFetch(`${upstream.url}/big`, { ...allow, maxBytes: 1000 })).rejects.toMatchObject({ status: 413 });
  });

  it('caps decompressed size, stopping compression bombs', async () => {
    await expect(guardedFetch(`${upstream.url}/bomb`, { ...allow, maxBytes: 100_000 })).rejects.toMatchObject({ status: 413 });
  });

  it('times out', async () => {
    await expect(guardedFetch(`${upstream.url}/slow`, { ...allow, timeoutMs: 50 })).rejects.toMatchObject({ status: 504 });
  });

  it('reports unreachable sites', async () => {
    const closed = await listen(() => undefined);
    const { url } = closed;
    await new Promise((resolve) => closed.server.close(resolve));
    await expect(guardedFetch(url, allow)).rejects.toMatchObject({ status: 502 });
  });

  it('sends no credentials, and identifies itself', async () => {
    seenHeaders.length = 0;
    await guardedFetch(`${upstream.url}/ok`, allow);
    expect(seenHeaders[0].cookie).toBeUndefined();
    expect(seenHeaders[0].authorization).toBeUndefined();
    expect(seenHeaders[0]['user-agent']).toMatch(/HyperSpace/);
  });

  describe('without allowPrivate', () => {
    it('refuses the loopback server by address', async () => {
      await expect(guardedFetch(`${upstream.url}/ok`, { allowPrivate: false })).rejects.toMatchObject({ status: 403 });
    });

    it('refuses a hostname that resolves to a private address, at connect time', async () => {
      // `localhost` passes URL validation; only the guarded DNS lookup can catch it.
      expect(() => validateTarget('http://localhost/')).not.toThrow();
      await expect(guardedFetch('http://localhost/ok', { allowPrivate: false })).rejects.toMatchObject({ status: 403 });
    });
  });
});

describe('proxy middleware', () => {
  let upstream: { server: Server; url: string };
  let proxy: { server: Server; url: string };
  const fetchVia = (target: string, init?: RequestInit) => fetch(`${proxy.url}/?url=${encodeURIComponent(target)}`, init);

  beforeAll(async () => {
    upstream = await listen((req, res) => {
      if (req.url === '/moved') {
        res.writeHead(301, { Location: '/page' }).end();
        return;
      }
      res.writeHead(req.url === '/gone' ? 410 : 200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'tracker=1',
        'Access-Control-Allow-Origin': '*',
      }).end('<script>alert(1)</script>');
    });
    proxy = await listen(createProxyMiddleware({ allowPrivate: true }));
  });

  afterAll(() => {
    for (const { server } of [upstream, proxy]) {
      server.closeAllConnections();
      server.close();
    }
  });

  it('serves upstream content with a content type', async () => {
    const res = await fetchVia(`${upstream.url}/page`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await res.text()).toContain('alert');
  });

  it('stops proxied content running on our origin if opened directly', async () => {
    const res = await fetchVia(`${upstream.url}/page`);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('does not relay cookies or CORS grants', async () => {
    const res = await fetchVia(`${upstream.url}/page`);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('reports the final URL after redirects', async () => {
    const res = await fetchVia(`${upstream.url}/moved`);
    expect(res.headers.get('x-final-url')).toBe(`${upstream.url}/page`);
  });

  it('relays upstream status, unmarked as a proxy error', async () => {
    const res = await fetchVia(`${upstream.url}/gone`);
    expect(res.status).toBe(410);
    expect(res.headers.get('x-proxy-error')).toBeNull();
  });

  it('marks its own failures', async () => {
    const res = await fetchVia('ftp://x.test/');
    expect(res.status).toBe(400);
    expect(res.headers.get('x-proxy-error')).toBe('1');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('requires a url', async () => {
    const res = await fetch(`${proxy.url}/`);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/Missing url/);
  });

  it('only allows GET', async () => {
    const res = await fetchVia(`${upstream.url}/page`, { method: 'POST' });
    expect(res.status).toBe(405);
  });

  it.each(['cross-site', 'same-site'])('refuses %s callers, so other pages cannot use it', async (site) => {
    const res = await fetchVia(`${upstream.url}/page`, { headers: { 'Sec-Fetch-Site': site } });
    expect(res.status).toBe(403);
  });

  it.each(['same-origin', 'none'])('serves %s callers', async (site) => {
    const res = await fetchVia(`${upstream.url}/page`, { headers: { 'Sec-Fetch-Site': site } });
    expect(res.status).toBe(200);
  });

  it('applies the private-address policy by default', async () => {
    const guarded = await listen(createProxyMiddleware());
    const res = await fetch(`${guarded.url}/?url=${encodeURIComponent(`${upstream.url}/page`)}`);
    guarded.server.closeAllConnections();
    guarded.server.close();
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('alert');
  });
});
