import { describe, expect, it } from 'vitest';
import { BLOCKED_FRESH_MS, BlockedSites } from '../../src/site/blockedSites';

const memory = () => {
  const values = new Map<string, string>();
  return { values, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v), removeItem: (k: string) => void values.delete(k) };
};

describe('BlockedSites', () => {
  it('remembers a site that turned us away, across visits', () => {
    const storage = memory();
    new BlockedSites(storage).add('https://shop.test/');
    expect(new BlockedSites(storage).has('https://shop.test/')).toBe(true);
    expect(new BlockedSites(storage).has('https://other.test/')).toBe(false);
  });
  it('tries the site again after a day, in case it relents', () => {
    let now = 1000;
    const sites = new BlockedSites(memory(), () => now);
    sites.add('https://shop.test/');
    now += BLOCKED_FRESH_MS - 1;
    expect(sites.has('https://shop.test/')).toBe(true);
    now += 2;
    expect(sites.has('https://shop.test/')).toBe(false);
  });
  it('forgets one, or all, when asked', () => {
    const sites = new BlockedSites(memory());
    sites.add('https://a.test/');
    sites.add('https://b.test/');
    sites.delete('https://a.test/');
    expect([sites.has('https://a.test/'), sites.has('https://b.test/')]).toEqual([false, true]);
    sites.clear();
    expect(sites.has('https://b.test/')).toBe(false);
  });
  it('shrugs off storage that is corrupt or unavailable', () => {
    const storage = memory();
    storage.setItem('vr-browser.blocked-sites', '{"https://a.test/": "yesterday", "https://b.test/": 5');
    expect(new BlockedSites(storage).has('https://a.test/')).toBe(false);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
    const sites = new BlockedSites(broken);
    expect(() => sites.add('https://a.test/')).not.toThrow();
    expect(sites.has('https://a.test/')).toBe(true);
  });
});
