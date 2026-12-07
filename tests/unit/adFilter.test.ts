// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isAdElement, isAdHost, isAdLabel, looksLikeBannerAd, wordsOf } from '../../src/site/adFilter';
import { proxied } from '../../src/site/proxyUrl';

const element = (html: string) => {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return holder.firstElementChild as Element;
};

describe('wordsOf', () => {
  it.each([
    ['ad-slot', ['ad', 'slot']],
    ['ad_slot', ['ad', 'slot']],
    ['adSlot', ['ad', 'slot']],
    ['top  banner', ['top', 'banner']],
  ])('splits %s', (value, words) => {
    expect(wordsOf(value)).toEqual(words);
  });
});

describe('isAdElement', () => {
  it.each([
    '<div class="ad"></div>',
    '<div class="ad-container"></div>',
    '<div id="top_ads"></div>',
    '<aside class="sidebarAdvert"></aside>',
    '<div class="advertisement"></div>',
    '<ins class="adsbygoogle"></ins>',
    '<div data-ad-slot="123"></div>',
    '<div data-google-query-id="x"></div>',
    '<div aria-label="Advertisement"></div>',
    '<section class="sponsored-links"></section>',
    '<div data-testid="ad-unit"></div>',
    '<a href="https://ad.doubleclick.net/x"><img src="/a.png"></a>',
    '<img src="https://tpc.googlesyndication.com/a.png">',
  ])('recognises %s', (html) => {
    expect(isAdElement(element(html))).toBe(true);
  });
  it.each([
    '<div class="header"></div>',
    '<div class="shadow"></div>',
    '<div class="loading"></div>',
    '<div class="address"></div>',
    '<div class="thread"></div>',
    '<div class="read-more"></div>',
    '<div class="badge"></div>',
    '<div class="promo"></div>',
    '<div class="sponsor-list"></div>',
    '<a href="https://example.com/"></a>',
    '<img src="https://example.com/ad.png">',
  ])('leaves %s alone', (html) => {
    expect(isAdElement(element(html))).toBe(false);
  });
  it('never takes the page itself for one, whatever it is called', () => {
    expect(isAdElement(element('<main class="has-ads"></main>'))).toBe(false);
    expect(isAdElement(element('<article class="ad"></article>'))).toBe(false);
  });
  it('does not take a container with a lot of real content for one', () => {
    expect(isAdElement(element(`<div class="with-ads">${'word '.repeat(300)}</div>`))).toBe(false);
  });
});

describe('isAdHost', () => {
  it.each(['https://ad.doubleclick.net/x', 'https://cdn.taboola.com/x', 'https://aax.amazon-adsystem.com/x', proxied('https://securepubads.g.doubleclick.net/x')])('recognises %s', (url) => {
    expect(isAdHost(url)).toBe(true);
  });
  it.each(['https://example.com/', 'https://notdoubleclick.net/', 'https://example.com/doubleclick.net', '', null, undefined])('leaves %s alone', (url) => {
    expect(isAdHost(url)).toBe(false);
  });
});

describe('isAdLabel', () => {
  it.each(['Advertisement', 'ADVERTISEMENT', ' Ad ', 'Sponsored', 'Sponsored content', 'Promoted', 'Paid partner'])('recognises %s', (text) => {
    expect(isAdLabel(text)).toBe(true);
  });
  it.each(['Advertisement standards in the UK', 'Sponsored by the council, the event went well', 'Adverts of the 1970s', 'Add to basket'])('leaves %s alone', (text) => {
    expect(isAdLabel(text)).toBe(false);
  });
});

describe('looksLikeBannerAd', () => {
  const page = 'https://www.news.test/story';
  it('sees a standard size linking off to another site', () => {
    expect(looksLikeBannerAd(728, 90, 'https://shop.test/', page)).toBe(true);
    expect(looksLikeBannerAd(300.2, 249.8, 'https://shop.test/', page)).toBe(true);
  });
  it('leaves that size alone without a link', () => {
    expect(looksLikeBannerAd(300, 250, undefined, page)).toBe(false);
  });
  it('leaves it alone within the same site', () => {
    expect(looksLikeBannerAd(300, 250, 'https://news.test/other', page)).toBe(false);
  });
  it('leaves other sizes alone', () => {
    expect(looksLikeBannerAd(800, 450, 'https://shop.test/', page)).toBe(false);
  });
});
