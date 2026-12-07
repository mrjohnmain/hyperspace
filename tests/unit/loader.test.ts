import { describe, expect, it, vi } from 'vitest';
import { asHtml, fetchPage, SiteCache, SiteLoadError } from '../../src/site/loader';
import { proxied } from '../../src/site/proxyUrl';
import { model } from './helpers';

const respond = (body: string, status: number, headers: Record<string, string>) => async () => new Response(body, { status, headers });

describe('fetchPage', () => {
  it('requests through the proxy and reads the final URL', async () => {
    const fetchFn = vi.fn(respond('<p>', 200, { 'Content-Type': 'text/html', 'X-Final-URL': 'https://a.test/b%20c' }));
    const page = await fetchPage('https://a.test/', fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledWith(proxied('https://a.test/'));
    expect(page).toEqual({ body: '<p>', contentType: 'text/html', finalUrl: 'https://a.test/b c', ok: true, status: 200 });
  });
  it('reports proxy refusals with their message', async () => {
    const fetchFn = respond('Private addresses are not allowed', 403, { 'X-Proxy-Error': '1' });
    await expect(fetchPage('http://x.test/', fetchFn as unknown as typeof fetch)).rejects.toThrow('Private addresses are not allowed');
  });
  it('renders a site\'s own HTML error pages, as a browser would', async () => {
    const page = await fetchPage('https://a.test/', respond('<h1>404</h1>', 404, { 'Content-Type': 'text/html' }) as unknown as typeof fetch);
    expect(page.body).toBe('<h1>404</h1>');
    expect(page.ok).toBe(false);
  });
  it('fails on non-HTML errors', async () => {
    await expect(fetchPage('https://a.test/', respond('x', 500, { 'Content-Type': 'text/plain' }) as unknown as typeof fetch)).rejects.toThrow(/500/);
  });
  it('reports the proxy being unreachable', async () => {
    const fetchFn = async () => Promise.reject(new TypeError('network'));
    await expect(fetchPage('https://a.test/', fetchFn as unknown as typeof fetch)).rejects.toBeInstanceOf(SiteLoadError);
  });
});

describe('asHtml', () => {
  const page = (contentType: string, body = 'b') => ({ body, contentType, finalUrl: 'https://a.test/f?x="y"' });
  it('passes HTML through', () => {
    expect(asHtml(page('text/html; charset=utf-8', '<h1>'))).toBe('<h1>');
    expect(asHtml(page('application/xhtml+xml', '<h1>'))).toBe('<h1>');
    expect(asHtml(page('', '<h1>'))).toBe('<h1>');
  });
  it('wraps images, escaping the URL', () => {
    const html = asHtml(page('image/png'));
    expect(html).toContain('<img src="https://a.test/f?x=&quot;y&quot;"');
  });
  it('wraps plain text, escaping markup', () => {
    expect(asHtml(page('text/plain', '<script>x</script>'))).toContain('<pre>&lt;script&gt;x&lt;/script&gt;</pre>');
  });
  it('refuses other formats', () => {
    expect(() => asHtml(page('application/zip; x=y'))).toThrow("Can't display application/zip content");
  });
});

describe('SiteCache', () => {
  it('shares results and in-flight loads, ignoring fragments', async () => {
    const load = vi.fn(async () => model());
    const cache = new SiteCache(load);
    const [a, b] = await Promise.all([cache.get('https://a.test/#x'), cache.get('https://a.test/#y')]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('retries after a failure', async () => {
    const load = vi.fn<(url: string) => Promise<ReturnType<typeof model>>>().mockRejectedValueOnce(new Error('x')).mockResolvedValue(model());
    const cache = new SiteCache(load);
    await expect(cache.get('https://a.test/')).rejects.toThrow('x');
    await new Promise((r) => setTimeout(r));
    await expect(cache.get('https://a.test/')).resolves.toBeDefined();
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('evicts the least recently used', async () => {
    const load = vi.fn(async () => model());
    const cache = new SiteCache(load, 2);
    await cache.get('https://a.test/');
    await cache.get('https://b.test/');
    await cache.get('https://a.test/');
    await cache.get('https://c.test/'); // Evicts b.
    await cache.get('https://a.test/');
    expect(load).toHaveBeenCalledTimes(3);
    await cache.get('https://b.test/');
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe('SiteCache with error pages', () => {
  it('does not hold on to them, so that the next visit tries again', async () => {
    const load = vi.fn(async () => model({ problem: '504 Gateway Timeout' }));
    const cache = new SiteCache(load);
    await cache.get('https://a.test/');
    await Promise.resolve();
    await cache.get('https://a.test/');
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('holds on to good pages', async () => {
    const load = vi.fn(async () => model());
    const cache = new SiteCache(load);
    await cache.get('https://a.test/');
    await Promise.resolve();
    await cache.get('https://a.test/');
    expect(load).toHaveBeenCalledOnce();
  });
});

describe('SiteCache.clear', () => {
  it('makes the next request load again', async () => {
    const load = vi.fn(async () => model());
    const cache = new SiteCache(load);
    await cache.get('https://a.test/');
    cache.clear();
    await cache.get('https://a.test/');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
