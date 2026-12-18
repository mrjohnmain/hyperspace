import { describe, it, expect } from 'vitest';
import { JarStore, CookieJarError, DEFAULT_COOKIE_JAR_LIMITS } from '../../server/cookieJar';

const http = (path = '/') => `http://example.com${path}`;
const https = (path = '/') => `https://example.com${path}`;

describe('JarStore domain scope', () => {
  it.each([
    ['Domain=example.com', true],
    ['Domain=.example.com', true],
    ['Domain=EXAMPLE.COM', true],
  ])('accepts exact Domain %s but stores host-only', (domain) => {
    const jar = new JarStore();
    expect(jar.setCookie('k', `sid=1; ${domain}`, http()).outcome).toBe('stored');
    expect(jar.getCookieHeader('k', http())).toBe('sid=1');
    expect(jar.getCookieHeader('k', 'http://sub.example.com/')).toBe('');
    expect(jar.getCookieHeader('k', 'http://badexample.com/')).toBe('');
    expect(jar.getCookieHeader('k', 'http://example.com.evil.test/')).toBe('');
  });

  it.each([
    'Domain=.com',
    'Domain=com',
    'Domain=evil.com',
    'Domain=sub.example.com',
    'Domain=.sub.example.com',
    'Domain=example.com.evil.test',
    'Domain=',
    'Domain=example..com',
    'Domain=.',
    'Domain=192.168.1.1',
  ])('rejects Domain that is not exact host: %s', (domain) => {
    const jar = new JarStore();
    expect(jar.setCookie('k', `sid=1; ${domain}`, http()).outcome).toBe('ignored');
    expect(jar.getCookieHeader('k', http())).toBe('');
  });

  it('rejects a parent Domain from a subdomain and never shares either direction', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 'a=1; Domain=example.com', 'http://sub.example.com/').outcome).toBe('ignored');
    expect(jar.setCookie('k', 'b=2', 'http://sub.example.com/').outcome).toBe('stored');
    expect(jar.getCookieHeader('k', 'http://example.com/')).toBe('');
    expect(jar.getCookieHeader('k', 'http://other.sub.example.com/')).toBe('');
  });

  it('does not leak across public suffixes or co.uk-style domains', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 'a=1; Domain=co.uk', 'http://shop.co.uk/').outcome).toBe('ignored');
    expect(jar.setCookie('k', 'b=2; Domain=.shop.co.uk', 'http://shop.co.uk/').outcome).toBe('stored');
    expect(jar.getCookieHeader('k', 'http://a.shop.co.uk/')).toBe('');
    expect(jar.getCookieHeader('k', 'http://shop.co.uk/')).toBe('b=2');
  });

  it('treats IP hosts as host-only and rejects Domain expansion', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 'a=1', 'http://127.0.0.1/').outcome).toBe('stored');
    expect(jar.getCookieHeader('k', 'http://127.0.0.1:8080/')).toBe('a=1');
    expect(jar.getCookieHeader('k', 'http://127.0.0.2/')).toBe('');
    expect(jar.setCookie('k', 'b=2; Domain=127.0.0.1', 'http://127.0.0.1/').outcome).toBe('stored');
    expect(jar.setCookie('k', 'c=3; Domain=127.0.0.2', 'http://127.0.0.1/').outcome).toBe('ignored');
  });
});

describe('JarStore isolation', () => {
  it('isolates identical cookies by jar key, including keys differing by whitespace/case', () => {
    const jar = new JarStore();
    jar.setCookie('browser:alice', 'sid=alice', http());
    jar.setCookie('browser:Alice', 'sid=Alice', http());
    jar.setCookie(' browser:alice', 'sid=space', http());
    expect(jar.getCookieHeader('browser:alice', http())).toBe('sid=alice');
    expect(jar.getCookieHeader('browser:Alice', http())).toBe('sid=Alice');
    expect(jar.getCookieHeader(' browser:alice', http())).toBe('sid=space');
    expect(jar.getCookieHeader('browser:bob', http())).toBe('');
  });

  it('isolates host case/trailing dot as distinct exact hosts', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1', 'http://Example.COM/');
    expect(jar.getCookieHeader('k', 'http://example.com/')).toBe('a=1');
    expect(jar.getCookieHeader('k', 'http://example.com./')).toBe('');
  });

  it('rejects empty, oversized, and control-containing jar keys', () => {
    const jar = new JarStore();
    for (const key of ['', 'x'.repeat(257), 'a\nb', 'a\0b']) {
      expect(() => jar.setCookie(key, 'a=1', http())).toThrow(CookieJarError);
      expect(() => jar.getCookieHeader(key, http())).toThrow(CookieJarError);
    }
  });

  it('caps number of jars by evicting the least-recently-used jar', () => {
    let now = 0;
    const jar = new JarStore({ maxJars: 2, now: () => now });
    jar.setCookie('a', 'a=1', http()); now += 10;
    jar.setCookie('b', 'b=1', http()); now += 10;
    jar.getCookieHeader('a', http()); now += 10; // b is now LRU
    jar.setCookie('c', 'c=1', http());
    expect(jar.cookieCount('a')).toBe(1);
    expect(jar.cookieCount('b')).toBe(0);
    expect(jar.cookieCount('c')).toBe(1);
  });
});

describe('JarStore Path behavior', () => {
  it('defaults Path to the request directory, not the file', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1', http('/dir/page.html'));
    jar.setCookie('k', 'b=2', http('/page.html'));
    expect(jar.getCookieHeader('k', http('/dir/other'))).toBe('a=1; b=2'); // b defaults to / and is also in scope
    expect(jar.getCookieHeader('k', http('/dir/sub/page'))).toBe('a=1; b=2');
    expect(jar.getCookieHeader('k', http('/other'))).toBe('b=2');
    expect(jar.getCookieHeader('k', http('/page.html.evil'))).toBe('b=2');
    const onlyB = new JarStore();
    onlyB.setCookie('k', 'a=1', http('/dir/page.html'));
    expect(onlyB.getCookieHeader('k', http('/dir/other'))).toBe('a=1');
    expect(onlyB.getCookieHeader('k', http('/other'))).toBe('');
  });

  it('does not default subdirectory Path=/dir to /dir2, /directory, or case variants', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1; Path=/dir', http());
    expect(jar.getCookieHeader('k', http('/dir'))).toBe('a=1');
    expect(jar.getCookieHeader('k', http('/dir/'))).toBe('a=1');
    expect(jar.getCookieHeader('k', http('/dir/x'))).toBe('a=1');
    expect(jar.getCookieHeader('k', http('/dir2'))).toBe('');
    expect(jar.getCookieHeader('k', http('/directory'))).toBe('');
    expect(jar.getCookieHeader('k', http('/DIR'))).toBe('');
  });

  it('handles trailing-slash Path and exact file path', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1; Path=/dir/', http());
    jar.setCookie('k', 'b=2; Path=/dir/file.txt', http());
    expect(jar.getCookieHeader('k', http('/dir/file.txt'))).toBe('b=2; a=1'); // longer Path first
    expect(jar.getCookieHeader('k', http('/dir/other.txt'))).toBe('a=1');
  });

  it('ignores invalid non-absolute Path and uses default instead', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1; Path=dir', http('/some/page'));
    expect(jar.getCookies('k')[0].path).toBe('/some');
  });

  it('sorts longer Path first, then oldest creation first', () => {
    let now = 1000;
    const jar = new JarStore({ now: () => now });
    jar.setCookie('k', 'root=1; Path=/', http()); now += 100;
    jar.setCookie('k', 'deep=1; Path=/a/b', http()); now += 100;
    jar.setCookie('k', 'mid=1; Path=/a', http()); now += 100;
    expect(jar.getCookieHeader('k', http('/a/b/c'))).toBe('deep=1; mid=1; root=1');
    const jar2 = new JarStore({ now: () => now });
    jar2.setCookie('k', 'first=1; Path=/', http()); now += 100;
    jar2.setCookie('k', 'second=1; Path=/', http());
    expect(jar2.getCookieHeader('k', http('/'))).toBe('first=1; second=1');
  });
});

describe('JarStore Secure/HttpOnly/SameSite', () => {
  it('only stores Secure over HTTPS and only sends over HTTPS', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 's=1; Secure', http()).outcome).toBe('ignored');
    expect(jar.setCookie('k', 's=1; Secure', https()).outcome).toBe('stored');
    expect(jar.getCookieHeader('k', https())).toBe('s=1');
    expect(jar.getCookieHeader('k', http())).toBe('');
  });

  it('tracks HttpOnly and SameSite without using them to weaken same-origin policy', () => {
    const jar = new JarStore();
    const result = jar.setCookie('k', 'a=1; HttpOnly; SameSite=Strict', http());
    expect(result.cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    jar.setCookie('k', 'b=2; SameSite=Lax', http());
    jar.setCookie('k', 'c=3; SameSite=None; Secure', https());
    expect(jar.getCookies('k', https(), { origin: https() }).find((c) => c.name === 'c')?.sameSite).toBe('None');
    expect(jar.getCookieHeader('k', http(), { origin: 'https://other.example.com' })).toBe('');
    expect(jar.getCookieHeader('k', http(), { origin: http() })).toContain('a=1');
  });

  it('parses SameSite case-insensitively and ignores invalid values; None requires Secure', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 'a=1; SameSite=sTrIcT', http()).cookie?.sameSite).toBe('Strict');
    expect(jar.setCookie('k', 'b=2; SameSite=bogus', http()).cookie?.sameSite).toBeNull();
    expect(jar.setCookie('k', 'c=3; SameSite=None', http()).outcome).toBe('ignored');
    expect(jar.setCookie('k', 'c=3; SameSite=None; Secure', https()).outcome).toBe('stored');
  });

  it('enforces __Secure- and __Host- prefix rules', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', '__Secure-a=1', https()).outcome).toBe('ignored');
    expect(jar.setCookie('k', '__Secure-a=1; Secure', https()).outcome).toBe('stored');
    expect(jar.setCookie('k', '__Host-b=1; Secure; Path=/', https()).outcome).toBe('stored');
    expect(jar.setCookie('k', '__Host-c=1; Secure; Path=/; Domain=example.com', https()).outcome).toBe('ignored');
    expect(jar.setCookie('k', '__Host-d=1; Secure; Path=/foo', https()).outcome).toBe('ignored');
  });
});

describe('JarStore expiry, deletion, duplicates', () => {
  it('Max-Age takes precedence over Expires, including Max-Age=0 over future Expires', () => {
    let now = 1_000_000;
    const jar = new JarStore({ now: () => now });
    jar.setCookie('k', 'a=1; Max-Age=3600; Expires=Thu, 01 Jan 2009 00:00:00 GMT', http());
    expect(jar.getCookieHeader('k', http())).toBe('a=1');
    jar.setCookie('k', 'a=1; Max-Age=0; Expires=Fri, 01 Jan 2100 00:00:00 GMT', http());
    expect(jar.getCookieHeader('k', http())).toBe('');
  });

  it('deletes on past Expires and Max-Age negative/zero, exactly at expiry', () => {
    let now = Date.UTC(2030, 0, 1);
    const jar = new JarStore({ now: () => now });
    jar.setCookie('k', 'a=1; Max-Age=10', http());
    expect(jar.getCookieHeader('k', http())).toBe('a=1');
    now += 9_999; expect(jar.getCookieHeader('k', http())).toBe('a=1');
    now += 1; expect(jar.getCookieHeader('k', http())).toBe('');
    jar.setCookie('k', 'b=2', http());
    jar.setCookie('k', 'b=2; Expires=Thu, 01 Jan 2009 00:00:00 GMT', http());
    expect(jar.getCookieHeader('k', http())).toBe('');
    jar.setCookie('k', 'c=3', http());
    jar.setCookie('k', 'c=3; Max-Age=-1', http());
    expect(jar.getCookieHeader('k', http())).toBe('');
  });

  it('invalid Max-Age/Expires are ignored and cookie remains session; invalid Max-Age lets Expires work', () => {
    let now = 1_000_000;
    const jar = new JarStore({ now: () => now });
    jar.setCookie('k', 'a=1; Max-Age=1.5; Expires=bogus', http());
    expect(jar.getCookies('k')[0].expiresAt).toBeNull();
    jar.setCookie('k', 'b=2; Max-Age=bogus; Expires=Fri, 01 Jan 2100 00:00:00 GMT', http());
    expect(jar.getCookies('k').find((c) => c.name === 'b')?.expiresAt).toBeGreaterThan(now);
  });

  it('caps Max-Age and Expires at 400 days', () => {
    const now = 1_000_000;
    const jar = new JarStore({ now: () => now });
    jar.setCookie('k', 'a=1; Max-Age=999999999999', http());
    jar.setCookie('k', 'b=2; Expires=Fri, 01 Jan 9999 00:00:00 GMT', http());
    const [a, b] = [jar.getCookies('k').find((c) => c.name === 'a'), jar.getCookies('k').find((c) => c.name === 'b')];
    expect(a?.expiresAt).toBe(now + DEFAULT_COOKIE_JAR_LIMITS.maxCookieAgeMs);
    expect(b?.expiresAt).toBe(now + DEFAULT_COOKIE_JAR_LIMITS.maxCookieAgeMs);
  });

  it('deletion requires matching host and Path; omitted Path does not delete root cookie', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1; Path=/', http('/dir/page'));
    jar.setCookie('k', 'a=; Max-Age=0', http('/dir/page')); // default Path=/dir, must not delete /
    expect(jar.getCookieHeader('k', http('/'))).toBe('a=1');
    jar.setCookie('k', 'a=; Max-Age=0; Path=/', http('/dir/page'));
    expect(jar.getCookieHeader('k', http('/'))).toBe('');
  });

  it('replaces same name+Path, keeps different Paths, ignores attributes not affecting identity', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1; Path=/; HttpOnly', http());
    expect(jar.setCookie('k', 'a=2; Path=/; Secure', https()).outcome).toBe('replaced'); // secure upgrade allowed? HTTP stored then HTTPS replacement maybe host same but secure ok
    jar.setCookie('k', 'a=3; Path=/sub', http());
    expect(jar.getCookies('k')).toHaveLength(2);
    expect(jar.getCookies('k').find((c) => c.path === '/')?.value).toBe('2');
  });

  it('non-Secure responses cannot replace or delete a Secure cookie; Secure may replace non-Secure', () => {
    const jar = new JarStore();
    jar.setCookie('k', 's=1; Secure', https());
    expect(jar.setCookie('k', 's=2', https()).outcome).toBe('ignored');
    expect(jar.setCookie('k', 's=; Max-Age=0', http()).outcome).toBe('ignored');
    expect(jar.getCookieHeader('k', https())).toBe('s=1');
    expect(jar.setCookie('k', 's=3; Secure', https()).outcome).toBe('replaced');
    const jar2 = new JarStore();
    jar2.setCookie('k', 'n=1', http());
    // HTTPS Secure replacement of a non-Secure cookie is allowed
    expect(jar2.setCookie('k', 'n=2; Secure', https()).outcome).toBe('replaced');
    expect(jar2.getCookieHeader('k', http())).toBe('');
  });
});

describe('JarStore parsing and caps', () => {
  it.each([
    'a@b=1',
    'bad name=1',
    '\r\na=1',
    'a=\r\nb',
    'a=b\n',
    'a=b\r\nX: y',
    'a=\u0000',
    'a=é',
    'a=b; Path=/\r\nX: y',
    'a=b; Secure=yes',
    'a=b; HttpOnly=1',
    '=1',
    'a',
  ])('rejects malformed Set-Cookie %j', (header) => {
    const jar = new JarStore();
    expect(jar.setCookie('k', header, http()).outcome).toBe('ignored');
  });

  it('rejects value with comma/semicolon/control and accepts empty value', () => {
    const jar = new JarStore();
    expect(jar.setCookie('k', 'a=b,c', http()).outcome).toBe('ignored');
    expect(jar.setCookie('k', 'a=b; Path=/ok; Expires=bogus', http()).outcome).toBe('stored'); // semicolon separates, not value
    expect(jar.setCookie('k', 'empty=', http()).outcome).toBe('stored');
  });

  it('enforces name, value, pair caps with multibyte semantics', () => {
    const jar = new JarStore({ maxNameBytes: 4, maxValueBytes: 6, maxPairBytes: 8 });
    expect(jar.setCookie('k', 'abcd=1234', http()).outcome).toBe('stored'); // 8 bytes
    expect(jar.setCookie('k', 'abcde=1', http()).outcome).toBe('ignored'); // name
    expect(jar.setCookie('k', 'a=1234567', http()).outcome).toBe('ignored'); // value
    expect(jar.setCookie('k', 'ab=123456', http()).outcome).toBe('stored'); // pair exactly cap
    const jar2 = new JarStore({ maxNameBytes: 10, maxValueBytes: 10, maxPairBytes: 8 });
    expect(jar2.setCookie('k', 'ab=123456', http()).outcome).toBe('stored');
    expect(jar2.setCookie('k', 'abc=123456', http()).outcome).toBe('ignored');
  });

  it('evicts least-recently-used per-host cookie at count cap and preserves most recently used', () => {
    let now = 0;
    const jar = new JarStore({ maxCookiesPerHost: 2, maxCookiesPerJar: 10, now: () => now });
    jar.setCookie('k', 'a=1; Path=/a', http()); now += 10;
    jar.setCookie('k', 'b=2; Path=/b', http()); now += 10;
    // touch only a, making b LRU
    expect(jar.getCookieHeader('k', http('/a'))).toBe('a=1'); now += 10;
    jar.setCookie('k', 'c=3; Path=/c', http());
    expect(jar.getCookieHeader('k', http('/a'))).toBe('a=1');
    expect(jar.getCookieHeader('k', http('/b'))).toBe('');
    expect(jar.getCookieHeader('k', http('/c'))).toBe('c=3');
  });

  it('enforces total jar count and byte caps with LRU eviction across hosts', () => {
    let now = 0;
    const jar = new JarStore({ maxCookiesPerJar: 2, maxCookiesPerHost: 10, maxJarBytes: 1000, now: () => now });
    jar.setCookie('k', 'a=1', 'http://a.test/'); now += 10;
    jar.setCookie('k', 'b=2', 'http://b.test/'); now += 10;
    jar.setCookie('k', 'c=3', 'http://c.test/');
    expect(jar.cookieCount('k')).toBe(2);
    expect(jar.getCookieHeader('k', 'http://a.test/')).toBe('');
    expect(jar.getCookieHeader('k', 'http://b.test/')).toBe('b=2');
    const jar2 = new JarStore({ maxJarBytes: 12, maxCookiesPerHost: 10, maxCookiesPerJar: 10, now: () => now });
    jar2.setCookie('k', 'a=12345', 'http://a.test/'); now += 10; // name+value+path=7? a=1? use sizes
    jar2.setCookie('k', 'b=12345', 'http://b.test/');
    expect(jar2.cookieCount('k')).toBe(1);
  });

  it('caps Cookie header bytes by skipping lowest-priority cookies', () => {
    const jar = new JarStore({ maxCookieHeaderBytes: 10 });
    jar.setCookie('k', 'small=1; Path=/', http());
    jar.setCookie('k', 'huge=123456789; Path=/', http());
    const header = jar.getCookieHeader('k', http());
    expect(Buffer.byteLength(header)).toBeLessThanOrEqual(10);
    expect(header).toContain('small=1');
    expect(header).not.toContain('huge=');
  });

  it('rejects cookie larger than jar byte cap without disturbing existing cookie', () => {
    const jar = new JarStore({ maxJarBytes: 5 });
    jar.setCookie('k', 'a=1', http());
    expect(jar.setCookie('k', 'a=123456', http()).outcome).toBe('ignored');
    expect(jar.getCookieHeader('k', http())).toBe('a=1');
  });

  it('sweeps expired cookies and idle/absolute jars, refreshes on access', () => {
    let now = 1000;
    const jar = new JarStore({ jarTtlMs: 100, maxJarLifetimeMs: 10000, now: () => now });
    jar.setCookie('k', 'a=1; Max-Age=1', http()); // expires at 2000
    now += 50; jar.getCookieHeader('k', http()); // refresh idle to 1050
    now += 950; // 2000, expired; also idle 950 >= 100 so jar itself is gone
    expect(jar.cookieCount('k')).toBe(0);
    now = 5000;
    jar.setCookie('k', 'b=2', http()); // idle jar recreated at 5000
    now += 99; jar.sweep(); expect(jar.jarCount()).toBe(1);
    now += 1; jar.sweep(); expect(jar.jarCount()).toBe(0); // idle exactly 100
    now = 20000;
    const jar2 = new JarStore({ jarTtlMs: Infinity, maxJarLifetimeMs: 100, now: () => now });
    jar2.setCookie('k', 'a=1', http());
    now += 99; jar2.getCookieHeader('k', http()); // access refreshes idle but not absolute lifetime
    now += 1; expect(jar2.jarCount()).toBe(0); // exactly 100 since creation
  });

  it('idle TTL is refreshed by cookie access, not by later wall-clock alone', () => {
    let now = 0;
    const jar = new JarStore({ jarTtlMs: 100, maxJarLifetimeMs: Infinity, now: () => now });
    jar.setCookie('k', 'a=1', http());
    now = 99; expect(jar.jarCount()).toBe(1); // sweep/count does not refresh
    jar.getCookieHeader('k', http()); // refresh at 99
    now = 198; expect(jar.jarCount()).toBe(1);
    now = 199; expect(jar.jarCount()).toBe(0);
  });

  it('caps total Set-Cookie headers processed per response', () => {
    const jar = new JarStore({ maxSetCookieHeaders: 2 });
    const results = jar.setCookies('k', ['a=1', 'b=2', 'c=3', 'd=4'], http());
    expect(results.map((r) => r.outcome)).toEqual(['stored', 'stored', 'ignored', 'ignored']);
    expect(results[2].reason).toMatch(/count cap/);
  });

  it('same-origin send policy: default direct same-origin, explicit cross-origin stripped, back allowed', () => {
    const jar = new JarStore();
    jar.setCookie('k', 'a=1', http());
    expect(jar.getCookieHeader('k', http())).toBe('a=1');
    expect(jar.getCookieHeader('k', http(), { origin: 'https://example.com' })).toBe(''); // scheme
    expect(jar.getCookieHeader('k', http(), { origin: 'http://example.com:8080' })).toBe(''); // port
    expect(jar.getCookieHeader('k', http(), { origin: 'http://sub.example.com' })).toBe('');
    expect(jar.getCookieHeader('k', http(), { origin: http() })).toBe('a=1');
    expect(jar.getCookieHeader('k', http(), { origin: http(), sameOrigin: false })).toBe('');
  });
});
