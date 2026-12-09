import { describe, expect, it } from 'vitest';
import { villageOf } from '../../src/app/villages';

describe('the villages beside your own', () => {
  it('makes a feed\'s latest items its cabins, named as the feed names them, without fetching each page', () => {
    const village = villageOf({
      kind: 'feed',
      id: '3',
      title: 'Night Sky News',
      siteUrl: 'https://sky.test/',
      items: [
        { title: 'A comet returns', url: 'https://sky.test/comet' },
        { title: '', url: 'https://sky.test/untitled' },
      ],
    });
    expect(village).toEqual({
      key: 'feed:3',
      kind: 'feed',
      title: 'Night Sky News',
      cabins: [
        { url: 'https://sky.test/comet', title: 'A comet returns', preview: false, site: 'https://sky.test/' },
        { url: 'https://sky.test/untitled', title: 'sky.test', preview: false, site: 'https://sky.test/' },
      ],
    });
  });

  it("dresses a feed's cabins as its site's own page, which may be below its host's root", () => {
    const [cabin] = villageOf({ kind: 'feed', id: '1', title: 'F', siteUrl: 'https://host.test/blog/', items: [{ title: 'T', url: 'https://host.test/blog/a' }] }).cabins;
    expect(cabin.site).toBe('https://host.test/blog/');
  });

  it("dresses a feed's cabins as its site, or failing that each item's", () => {
    const [cabin] = villageOf({ kind: 'feed', id: '1', title: 'F', siteUrl: '', items: [{ title: 'T', url: 'https://news.test/a/b' }] }).cabins;
    expect(cabin.site).toBe('https://news.test/');
  });

  it('names a feed with no title of its own by its site', () => {
    expect(villageOf({ kind: 'feed', id: 'https://x.test/rss', title: '', siteUrl: 'https://x.test/', items: [] }).title).toBe('x.test');
  });

  it('makes a friend\'s shared links their cabins, under their name, each dressed as its site', () => {
    const village = villageOf({ kind: 'friend', id: 12, name: 'Alex', bookmarks: [{ url: 'https://a.test/', title: 'A', shared: true }, { url: 'https://b.test/', title: 'Mine', custom: true }] });
    expect(village.key).toBe('friend:12');
    expect(village.title).toBe("Alex's links");
    expect(village.cabins).toEqual([{ url: 'https://a.test/', title: 'A' }, { url: 'https://b.test/', title: 'Mine', custom: true }]);
  });
});
