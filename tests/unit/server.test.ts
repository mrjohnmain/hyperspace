import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../server/api';
import { createAppHandler } from '../../server/app';

function listen(handler: RequestListener): Promise<{ server: Server; url: string; port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

/** Sends a path exactly as written, which fetch would have normalised. */
function rawGet(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    }).on('error', reject).end();
  });
}

describe('the packaged server', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof listen>>;
  let upstream: Awaited<ReturnType<typeof listen>>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-server-'));
    const root = join(dir, 'public');
    mkdirSync(join(root, 'assets'), { recursive: true });
    mkdirSync(join(root, 'empty'));
    writeFileSync(join(root, 'index.html'), '<title>Home</title>');
    for (const page of ['app', 'about', 'contact', 'privacy', 'terms']) {
      mkdirSync(join(root, page));
      writeFileSync(join(root, page, 'index.html'), `<title>${page}</title>`);
    }
    writeFileSync(join(root, '.env'), 'SECRET=1');
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.git', 'config'), 'secret');
    writeFileSync(join(root, 'assets', 'app-abc.js'), 'console.log(1)');
    writeFileSync(join(root, 'logo.svg'), '<svg/>');
    writeFileSync(join(root, 'data.unknownext'), 'x');
    writeFileSync(join(root, 'with space.json'), '{}');
    writeFileSync(join(dir, 'secret.txt'), 'secret');
    symlinkSync(join(dir, 'secret.txt'), join(root, 'link.txt'));
    app = await listen(createAppHandler(root, createApi({ proxy: { allowPrivate: true } })));
    upstream = await listen((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>from elsewhere</p>');
    });
  });
  afterAll(() => {
    for (const { server } of [app, upstream]) {
      server.closeAllConnections();
      server.close();
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves the landing page at its root', async () => {
    const res = await fetch(`${app.url}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toBe('<title>Home</title>');
  });
  it.each([
    ['/app/', 'app'],
    ['/about/', 'about'],
    ['/contact/', 'contact'],
    ['/privacy/', 'privacy'],
    ['/terms/', 'terms'],
    ['/app/index.html', 'app'],
  ])('serves the page %s', async (path, title) => {
    const res = await fetch(app.url + path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toBe(`<title>${title}</title>`);
  });
  it.each([
    ['/app', '/app/'],
    ['/about', '/about/'],
    ['/contact', '/contact/'],
    ['/privacy', '/privacy/'],
    ['/terms', '/terms/'],
    ['/app?debug&splash', '/app/?debug&splash'],
  ])('sends %s on to %s, so the page\'s relative addresses work', async (path, location) => {
    const res = await fetch(app.url + path, { redirect: 'manual' });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(location);
  });
  it('gives the app its own policy, and the plain pages a strict one', async () => {
    const appPolicy = (await fetch(`${app.url}/app/`)).headers.get('content-security-policy')!;
    expect(appPolicy).toContain("img-src 'self' data: blob:");
    expect(appPolicy).toContain("frame-src 'self' about:");
    expect(appPolicy).toContain("frame-ancestors 'self'");
    for (const path of ['/', '/about/', '/contact/', '/privacy/', '/terms/']) {
      const policy = (await fetch(app.url + path)).headers.get('content-security-policy')!;
      expect(policy).toContain("default-src 'self'");
      expect(policy).toContain("script-src 'self'");
      expect(policy).toContain("style-src 'self';");
      expect(policy).toContain("connect-src 'self'");
      expect(policy).toContain("frame-src 'none'");
      expect(policy).toContain("frame-ancestors 'self'");
      expect(policy).not.toContain('unsafe-inline');
      expect(policy).not.toContain('blob:');
    }
    expect((await fetch(`${app.url}/logo.svg`)).headers.get('content-security-policy')).toBeNull();
  });
  it('lets search engines index the plain pages, but not the app or anything else', async () => {
    for (const path of ['/', '/about/', '/contact/', '/privacy/', '/terms/']) expect((await fetch(app.url + path)).headers.get('x-robots-tag')).toBeNull();
    for (const path of ['/app/', '/logo.svg', '/nope', '/api/me']) expect((await fetch(app.url + path)).headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });
  it.each([
    ['/assets/app-abc.js', 'text/javascript'],
    ['/logo.svg', 'image/svg+xml'],
    ['/data.unknownext', 'application/octet-stream'],
    ['/with%20space.json', 'application/json'],
  ])('serves %s as %s', async (path, type) => {
    const res = await fetch(app.url + path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain(type);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('lets browsers keep hashed assets, but not the page', async () => {
    expect((await fetch(`${app.url}/assets/app-abc.js`)).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${app.url}/`)).headers.get('cache-control')).toBe('no-cache');
  });
  it('ignores query strings', async () => {
    expect((await fetch(`${app.url}/logo.svg?v=2`)).status).toBe(200);
  });
  it('answers HEAD without a body', async () => {
    const res = await fetch(`${app.url}/logo.svg`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('6');
    expect(await res.text()).toBe('');
  });
  it('refuses other methods', async () => {
    const res = await fetch(`${app.url}/logo.svg`, { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toContain('GET');
  });
  it.each(['/nope', '/empty/'])('reports %s as not found', async (path) => {
    expect((await fetch(app.url + path)).status).toBe(404);
  });
  it.each(['/../secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/bad%00byte', '/%zz', '/link.txt', '/.env', '/.git/config', '/%2eenv', '/app/../.env'])('never serves %s', async (path) => {
    const status = await rawGet(app.port, path);
    expect(status).toBe(404);
  });
  it('runs the proxy at the address the page expects', async () => {
    const res = await fetch(`${app.url}/api/fetch?url=${encodeURIComponent(`${upstream.url}/`)}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<p>from elsewhere</p>');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
  });
  it('keeps the proxy\'s protection against other sites using it', async () => {
    const res = await fetch(`${app.url}/api/fetch?url=${encodeURIComponent(`${upstream.url}/`)}`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(res.status).toBe(403);
  });
  it('refuses private addresses by default', async () => {
    const guarded = await listen(createAppHandler(join(dir, 'public')));
    const res = await fetch(`${guarded.url}/api/fetch?url=${encodeURIComponent(`${upstream.url}/`)}`);
    guarded.server.closeAllConnections();
    guarded.server.close();
    expect(res.status).toBe(403);
  });
});
