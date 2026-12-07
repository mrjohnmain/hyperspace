// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../../src/app/bookmarkStore';
import { assessLogo, plaqueFor } from '../../src/site/logoCheck';
import { pageInfoFor, pageTitleFor } from '../../src/site/pageInfo';
import { PageInfoCache } from '../../src/site/pageInfoCache';

const KEY = 'vr-browser.page-info';

function memory(): KeyValueStore & { value: () => string | null } {
  let value: string | null = null;
  return {
    getItem: () => value,
    setItem: (_k, next) => {
      value = next;
    },
    removeItem: () => {
      value = null;
    },
    value: () => value,
  };
}

describe('PageInfoCache', () => {
  let time = 1000;
  const now = () => time;
  beforeEach(() => {
    time = 1000;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('knows nothing at first', () => {
    expect(new PageInfoCache(memory(), now).get('https://a.test/')).toBeNull();
  });
  it('gives back what it was told, ignoring URL fragments', () => {
    const cache = new PageInfoCache(memory(), now);
    cache.set('https://a.test/#x', { title: 'A', logoSrc: 'data:image/png;base64,AA' });
    expect(cache.get('https://a.test/#y')).toEqual({ title: 'A', logoSrc: 'data:image/png;base64,AA' });
  });
  it('is saved shortly afterwards, and read back next time', () => {
    const storage = memory();
    new PageInfoCache(storage, now).set('https://a.test/', { title: 'A' });
    expect(storage.value()).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(new PageInfoCache(storage, now).get('https://a.test/')).toEqual({ title: 'A' });
  });
  it('flush saves at once', () => {
    const storage = memory();
    const cache = new PageInfoCache(storage, now);
    cache.set('https://a.test/', { title: 'A' });
    cache.flush();
    expect(storage.value()).toContain('"A"');
  });
  it('goes stale after a week', () => {
    const cache = new PageInfoCache(memory(), now);
    cache.set('https://a.test/', { title: 'A' });
    time += 6 * 86_400_000;
    expect(cache.get('https://a.test/')).not.toBeNull();
    time += 2 * 86_400_000;
    expect(cache.get('https://a.test/')).toBeNull();
  });
  it('retries a failure sooner than that', () => {
    const cache = new PageInfoCache(memory(), now);
    cache.markFailed('https://a.test/');
    expect(cache.get('https://a.test/')).toEqual({ failed: true });
    time += 2 * 3_600_000;
    expect(cache.get('https://a.test/')).toBeNull();
  });
  it('stores a logo shared by many pages only once', () => {
    const storage = memory();
    const cache = new PageInfoCache(storage, now);
    const logoSrc = `data:image/png;base64,${'A'.repeat(5000)}`;
    cache.set('https://a.test/1', { logoSrc });
    cache.set('https://a.test/2', { logoSrc });
    cache.flush();
    const text = storage.value() as string;
    expect(text.length).toBeLessThan(6000);
    expect(cache.get('https://a.test/2')?.logoSrc).toBe(logoSrc);
  });
  it('drops the oldest pages rather than exceed its budget', () => {
    const storage = memory();
    const cache = new PageInfoCache(storage, now);
    for (let i = 0; i < 8; i++) {
      time += 1;
      cache.set(`https://a.test/${i}`, { logoSrc: `data:image/png;base64,${String(i).repeat(600_000)}` });
    }
    cache.flush();
    expect((storage.value() as string).length).toBeLessThanOrEqual(3_000_000);
    expect(cache.get('https://a.test/0')).toBeNull();
    expect(cache.get('https://a.test/7')).not.toBeNull();
  });
  it('makes room when storage is full despite the budget', () => {
    let writes = 0;
    const saved: string[] = [];
    const storage = { getItem: () => null, removeItem: () => undefined, setItem: (_k: string, v: string) => {
      if (++writes < 3) throw new Error('quota');
      saved.push(v);
    } };
    const cache = new PageInfoCache(storage, now);
    for (let i = 0; i < 5; i++) {
      time += 1;
      cache.set(`https://a.test/${i}`, { title: `${i}` });
    }
    cache.flush();
    expect(saved).toHaveLength(1);
    expect(cache.get('https://a.test/0')).toBeNull();
    expect(cache.get('https://a.test/4')).not.toBeNull();
  });
  it('gives up quietly if nothing can be stored', () => {
    const storage = { getItem: () => null, removeItem: () => undefined, setItem: () => { throw new Error('quota'); } };
    const cache = new PageInfoCache(storage, now);
    cache.set('https://a.test/', { title: 'A' });
    expect(() => cache.flush()).not.toThrow();
  });
  it('works with no storage at all', () => {
    const cache = new PageInfoCache(null, now);
    cache.set('https://a.test/', { title: 'A' });
    cache.flush();
    expect(cache.get('https://a.test/')).toEqual({ title: 'A' });
  });
  it.each(['{broken', '{"nothing":"useful"}', '[]'])('survives corrupt storage: %s', (raw) => {
    const storage = memory();
    storage.setItem(KEY, raw);
    expect(new PageInfoCache(storage, now).get('https://a.test/')).toBeNull();
  });
  it('clear forgets everything, immediately', () => {
    const storage = memory();
    const cache = new PageInfoCache(storage, now);
    cache.set('https://a.test/', { title: 'A' });
    cache.clear();
    expect(cache.get('https://a.test/')).toBeNull();
    expect(storage.value()).not.toContain('"A"');
  });
});

describe('pageInfoFor', () => {
  const cache = () => new PageInfoCache(null);

  it('reads a page the first time, then answers from memory', async () => {
    const read = vi.fn(async () => ({ title: 'A' }));
    const c = cache();
    expect(await pageInfoFor('https://a.test/', c, read)).toEqual({ title: 'A' });
    expect(await pageInfoFor('https://a.test/', c, read)).toEqual({ title: 'A' });
    expect(read).toHaveBeenCalledOnce();
  });
  it('remembers a failure rather than asking again each visit', async () => {
    const read = vi.fn(async () => {
      throw new Error('down');
    });
    const c = cache();
    expect(await pageInfoFor('https://a.test/', c, read)).toBeNull();
    expect(await pageInfoFor('https://a.test/', c, read)).toBeNull();
    expect(read).toHaveBeenCalledOnce();
  });
});

describe('pageTitleFor', () => {
  it('takes the site name off the end', () => {
    expect(pageTitleFor('Talk:Virtual reality - Wikipedia', 'Virtual reality - Wikipedia')).toBe('Talk:Virtual reality');
    expect(pageTitleFor('News | The Site', 'Home | The Site')).toBe('News');
  });
  it('recognises a shortened site name', () => {
    expect(pageTitleFor('Gear - Alpha', 'Alpha Outfitters')).toBe('Gear');
  });
  it('takes it off the start as well', () => {
    expect(pageTitleFor('The Site - News', 'The Site - Home')).toBe('News');
  });
  it('keeps titles that do not share anything', () => {
    expect(pageTitleFor('Something Else: A Subtitle', 'The Site')).toBe('Something Else: A Subtitle');
  });
  it('keeps a title that is only the site name, if different from this page', () => {
    expect(pageTitleFor('Adafruit Blog', 'Adafruit')).toBe('Adafruit Blog');
  });
  it('adds nothing when it is this very page, or has no title', () => {
    expect(pageTitleFor('The Site', 'The Site')).toBeUndefined();
    expect(pageTitleFor('', 'The Site')).toBeUndefined();
    expect(pageTitleFor(undefined, 'The Site')).toBeUndefined();
    expect(pageTitleFor('   ', 'The Site')).toBeUndefined();
  });
  it.each(['Captcha', 'Just a moment...', 'Access Denied', 'Attention Required! | Cloudflare', '404 Not Found', 'Page not found', 'Are you a robot?', 'Forbidden', 'Error'])('rejects %s, which describes a refusal and not the page', (title) => {
    expect(pageTitleFor(title, 'The Site')).toBeUndefined();
  });
  it('shortens very long titles', () => {
    const result = pageTitleFor('x'.repeat(200), 'The Site');
    expect(result?.length).toBeLessThanOrEqual(70);
    expect(result?.endsWith('…')).toBe(true);
  });
  it('tidies whitespace', () => {
    expect(pageTitleFor('  A \n  page ', 'Site')).toBe('A page');
  });
});

describe('assessLogo', () => {
  const pixels = (fill: (i: number) => number[], n = 100) => Array.from({ length: n }, (_, i) => fill(i)).flat();

  it('calls an entirely transparent image blank', () => {
    expect(assessLogo(pixels(() => [0, 0, 0, 0])).blank).toBe(true);
  });
  it('calls an empty image blank', () => {
    expect(assessLogo([]).blank).toBe(true);
  });
  it('calls a featureless solid block blank', () => {
    expect(assessLogo(pixels(() => [128, 0, 0, 255])).blank).toBe(true);
  });
  it('accepts an opaque image with something in it', () => {
    expect(assessLogo(pixels((i) => (i < 50 ? [255, 255, 255, 255] : [0, 0, 0, 255]))).blank).toBe(false);
  });
  it('accepts a single-colour shape on transparency', () => {
    const result = assessLogo(pixels((i) => (i < 30 ? [255, 255, 255, 255] : [0, 0, 0, 0])));
    expect(result.blank).toBe(false);
    expect(result.ink).toBe('#ffffff');
    expect(result.coverage).toBeCloseTo(0.3);
  });
  it('ignores nearly transparent pixels', () => {
    expect(assessLogo(pixels(() => [0, 0, 0, 10])).coverage).toBe(0);
  });
  it('averages the visible colours', () => {
    expect(assessLogo(pixels((i) => (i < 50 ? [255, 0, 0, 255] : [0, 0, 255, 255]))).ink).toBe('#800080');
  });
});

describe('plaqueFor', () => {
  const shape = (ink: string) => ({ coverage: 0.3, ink, blank: false });

  it('keeps the site\'s colour when the logo reads on it', () => {
    expect(plaqueFor(shape('#000000'), '#ffffff')).toBe('#ffffff');
    expect(plaqueFor(shape('#ffffff'), '#10204a')).toBe('#10204a');
  });
  it('changes it when the logo would vanish', () => {
    expect(plaqueFor(shape('#ffffff'), '#ffffff')).toBe('#000000');
    expect(plaqueFor(shape('#000000'), '#111111')).toBe('#ffffff');
  });
  it('leaves an image that brings its own background alone', () => {
    expect(plaqueFor({ coverage: 1, ink: '#ffffff', blank: false }, '#ffffff')).toBe('#ffffff');
  });
});
