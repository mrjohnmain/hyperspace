import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../../src/app/bookmarkStore';
import { isErrorTitle } from '../../src/site/errorTitle';
import { applyIgnoreRules, IgnoreRules, isIgnoredLink, normalizeSite } from '../../src/site/ignoreRules';
import type { Block } from '../../src/site/model';
import { model, run } from './helpers';

const PAGE = 'https://en.wikipedia.org/wiki/Virtual_reality';
const wiki = [{ fragment: 'Talk:', site: 'wikipedia.org' }];

describe('isIgnoredLink', () => {
  it('matches part of an address on the site it applies to', () => {
    expect(isIgnoredLink('https://en.wikipedia.org/wiki/Talk:Virtual_reality', PAGE, wiki)).toBe(true);
  });
  it('covers subdomains of the site', () => {
    expect(isIgnoredLink('https://de.wikipedia.org/wiki/Talk:X', 'https://de.wikipedia.org/wiki/Y', wiki)).toBe(true);
  });
  it('sees through escaping', () => {
    expect(isIgnoredLink('https://en.wikipedia.org/wiki/Talk%3AVirtual_reality', PAGE, wiki)).toBe(true);
  });
  it('ignores case', () => {
    expect(isIgnoredLink('https://en.wikipedia.org/wiki/TALK:X', PAGE, wiki)).toBe(true);
  });
  it('looks in the query and fragment too', () => {
    expect(isIgnoredLink('https://en.wikipedia.org/w/index.php?title=Talk:X', PAGE, wiki)).toBe(true);
    expect(isIgnoredLink('https://en.wikipedia.org/wiki/X#Talk:Y', PAGE, wiki)).toBe(true);
  });
  it('leaves other addresses alone', () => {
    expect(isIgnoredLink('https://en.wikipedia.org/wiki/Headset', PAGE, wiki)).toBe(false);
  });
  it('does not apply on other sites', () => {
    expect(isIgnoredLink('https://other.test/Talk:X', 'https://other.test/', wiki)).toBe(false);
  });
  it('is not fooled by a similar domain', () => {
    expect(isIgnoredLink('https://notwikipedia.org/Talk:X', 'https://notwikipedia.org/', wiki)).toBe(false);
  });
  it('applies a rule with no site everywhere', () => {
    const everywhere = [{ fragment: 'print=', site: null }];
    expect(isIgnoredLink('https://a.test/p?print=1', 'https://a.test/', everywhere)).toBe(true);
    expect(isIgnoredLink('https://b.test/p?print=1', 'https://b.test/', everywhere)).toBe(true);
  });
  it('never applies to links leaving the site', () => {
    const everywhere = [{ fragment: 'print=', site: null }];
    expect(isIgnoredLink('https://b.test/p?print=1', 'https://a.test/', everywhere)).toBe(false);
    expect(isIgnoredLink('https://other.test/wiki/Talk:X', PAGE, wiki)).toBe(false);
  });
  it('treats www as the same site', () => {
    expect(isIgnoredLink('https://www.a.test/x', 'https://a.test/', [{ fragment: 'x', site: null }])).toBe(true);
  });
  it('copes with odd addresses', () => {
    expect(isIgnoredLink('not a url', PAGE, wiki)).toBe(false);
    expect(isIgnoredLink('https://en.wikipedia.org/%zz/Talk:X', PAGE, wiki)).toBe(true);
    expect(isIgnoredLink('https://a.test/', 'not a url', wiki)).toBe(false);
  });
});

describe('applyIgnoreRules', () => {
  const talk = 'https://en.wikipedia.org/wiki/Talk:X';
  const good = 'https://en.wikipedia.org/wiki/Y';
  const site = (blocks: Block[], links = [{ href: talk, label: 'Talk', role: 'nav' as const }, { href: good, label: 'Y', role: 'nav' as const }]) => model({ url: PAGE, blocks, links });
  const para = (href: string): Block => ({ kind: 'paragraph', align: 'left', runs: [run('words', { href })] });

  it('takes away the doors', () => {
    expect(applyIgnoreRules(site([]), wiki).links.map((l) => l.href)).toEqual([good]);
  });
  it('leaves the words, without the link, in every kind of block', () => {
    const blocks: Block[] = [
      para(talk),
      { kind: 'heading', level: 2, align: 'left', runs: [run('words', { href: talk })] },
      { kind: 'quote', align: 'left', runs: [run('words', { href: talk })] },
      { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('words', { href: talk })], children: [{ kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('nested', { href: talk })], children: [] }] }] }] },
      { kind: 'table', rows: [{ header: false, cells: [[run('words', { href: talk })]] }] },
      { kind: 'image', src: '/a.png', alt: 'A', widthPx: 500, heightPx: 400, href: talk },
    ];
    const out = applyIgnoreRules(site(blocks), wiki);
    expect(JSON.stringify(out.blocks)).not.toContain('Talk:');
    expect(JSON.stringify(out.blocks)).toContain('words');
    expect(JSON.stringify(out.blocks)).toContain('nested');
    expect(out.blocks).toHaveLength(blocks.length);
    expect(out.blocks[5]).toMatchObject({ kind: 'image', src: '/a.png' });
  });
  it('leaves other links alone', () => {
    const [block] = applyIgnoreRules(site([para(good)]), wiki).blocks;
    expect(block).toEqual(para(good));
  });
  it('does not change the original, so rules can be changed later', () => {
    const original = site([para(talk)]);
    applyIgnoreRules(original, wiki);
    expect(JSON.stringify(original.blocks)).toContain('Talk:');
    expect(original.links).toHaveLength(2);
  });
  it('with no rules, gives back the same page', () => {
    const original = site([]);
    expect(applyIgnoreRules(original, [])).toBe(original);
  });
});

describe('normalizeSite', () => {
  it.each([
    ['wikipedia.org', 'wikipedia.org'],
    [' WWW.Wikipedia.org ', 'wikipedia.org'],
    ['https://en.wikipedia.org/wiki/X', 'en.wikipedia.org'],
  ])('reads %s as %s', (input, expected) => {
    expect(normalizeSite(input)).toBe(expected);
  });
  it.each(['', 'not a site', 'word'])('refuses %j', (input) => {
    expect(normalizeSite(input)).toBeNull();
  });
});

describe('IgnoreRules', () => {
  const storage = (): KeyValueStore & { value: () => string | null } => {
    let value: string | null = null;
    return { getItem: () => value, setItem: (_k, v) => { value = v; }, removeItem: () => { value = null; }, value: () => value };
  };
  it('starts with Wikipedia\'s Talk and File pages', () => {
    expect(new IgnoreRules(storage()).list).toEqual([{ fragment: 'Talk:', site: 'wikipedia.org' }, { fragment: 'File:', site: 'wikipedia.org' }]);
  });
  it('remembers additions', () => {
    const store = storage();
    expect(new IgnoreRules(store).add('Help:', 'wikipedia.org')).toBeNull();
    expect(new IgnoreRules(store).list).toContainEqual({ fragment: 'Help:', site: 'wikipedia.org' });
  });
  it('takes a blank site to mean all sites', () => {
    const rules = new IgnoreRules(storage());
    rules.add('print=', '  ');
    expect(rules.list).toContainEqual({ fragment: 'print=', site: null });
  });
  it('remembers removals, including of the starting ones', () => {
    const store = storage();
    const rules = new IgnoreRules(store);
    rules.remove({ fragment: 'Talk:', site: 'wikipedia.org' });
    expect(new IgnoreRules(store).list).toEqual([{ fragment: 'File:', site: 'wikipedia.org' }]);
  });
  it('removing them all does not bring them back', () => {
    const store = storage();
    const rules = new IgnoreRules(store);
    for (const rule of [...rules.list]) rules.remove(rule);
    expect(new IgnoreRules(store).list).toEqual([]);
  });
  it('refuses blanks, duplicates and nonsense sites', () => {
    const rules = new IgnoreRules(storage());
    expect(rules.add('  ', '')).toMatch(/Enter part/);
    expect(rules.add('talk:', 'wikipedia.org')).toMatch(/already/);
    expect(rules.add('x', 'not a site')).toMatch(/website/);
    expect(rules.list).toHaveLength(2);
  });
  it('allows the same words on a different site', () => {
    expect(new IgnoreRules(storage()).add('Talk:', 'other.test')).toBeNull();
  });
  it.each(['{broken', '{"a":1}'])('falls back on the defaults for corrupt storage: %s', (raw) => {
    const store = storage();
    store.setItem('k', raw);
    expect(new IgnoreRules(store).list).toHaveLength(2);
  });
  it('skips bad entries', () => {
    const store = storage();
    store.setItem('k', JSON.stringify([{ fragment: '' }, { nope: 1 }, { fragment: 'ok', site: 5 }]));
    expect(new IgnoreRules(store).list).toEqual([{ fragment: 'ok', site: null }]);
  });
  it('works with no storage', () => {
    const rules = new IgnoreRules(null);
    expect(rules.add('x', '')).toBeNull();
    expect(rules.list).toHaveLength(3);
  });
});

describe('isErrorTitle', () => {
  it.each([
    '504 Gateway Timeout', '504 Gateway Time-out', '502 Bad Gateway', '503 Service Unavailable', '500 Internal Server Error',
    '404 Not Found', '403 Forbidden', 'Error 503', 'HTTP Error 500', 'Page not found', 'Access Denied', 'Just a moment...',
    'Attention Required! | Cloudflare', 'Captcha', 'Are you a robot?', 'Forbidden', 'Service Temporarily Unavailable', 'Too Many Requests', 'Error',
  ])('recognises %s', (title) => {
    expect(isErrorTitle(title)).toBe(true);
  });
  it.each([
    'Project Gutenberg', 'The 500 Greatest Albums', 'Top 404 Tips', 'Virtual reality - Wikipedia', 'Boeing 747', 'Error correction codes explained', 'Gateway to the West', '', undefined,
  ])('leaves %s alone', (title) => {
    expect(isErrorTitle(title)).toBe(false);
  });
});
